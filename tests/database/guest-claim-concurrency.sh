#!/usr/bin/env bash
set -euo pipefail

# Run only against the isolated CI database.
work_dir=$(mktemp -d)
first=
trap 'touch "$work_dir/release"; if test -n "$first"; then wait "$first" || true; fi; rm -rf "$work_dir"' EXIT
db=(-X -qAt -v ON_ERROR_STOP=1)
inquiry=18200000-0000-0000-0000-000000000009
owner=18100000-0000-0000-0000-000000000009
psql "${db[@]}" >/dev/null <<SQL
insert into auth.users values ('$owner','claim-race@example.invalid',now());
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description)
values('$inquiry',null,'claim-race@example.invalid','Pickup','Delivery','Fixture');
insert into dz_private.guest_receipts(client_reference,inquiry_id,network_key,payload)
values('DZT-20261126-RACE01','$inquiry',repeat('b',64),'{"contact":{"email":"claim-race@example.invalid"}}');
set role service_role;
select public.issue_guest_inquiry_claim('DZT-20261126-RACE01','claim-race@example.invalid',repeat('d',64));
SQL

claim="select coalesce(public.redeem_guest_inquiry_claim(repeat('d',64),'$owner')::text,'unavailable')"
psql "${db[@]}" >"$work_dir/first" <<SQL &
begin;
set local role service_role;
$claim;
\! touch '$work_dir/claimed'
\! while test ! -f '$work_dir/release'; do sleep .05; done
commit;
SQL
first=$!
for attempt in {1..100}; do
 test ! -f "$work_dir/claimed" || break
 sleep .05
done
test -f "$work_dir/claimed"

PGAPPNAME=dz_guest_claim_contender psql "${db[@]}" >"$work_dir/second" <<SQL &
set role service_role;
$claim;
SQL
second=$!
for attempt in {1..100}; do
 if test "$(psql "${db[@]}" -c "select count(*) from pg_stat_activity where application_name='dz_guest_claim_contender' and wait_event_type='Lock'")" = 1; then
  touch "$work_dir/contended"
  break
 fi
 sleep .05
done
touch "$work_dir/release"
wait "$first"
first=
wait "$second"
test -f "$work_dir/contended"
test "$(cat "$work_dir/first")" = "$inquiry"
test "$(cat "$work_dir/second")" = unavailable
test "$(psql "${db[@]}" -c "select customer_id from public.transport_inquiries where id='$inquiry'")" = "$owner"
echo 'Exactly one concurrent guest inquiry claim succeeded.'
