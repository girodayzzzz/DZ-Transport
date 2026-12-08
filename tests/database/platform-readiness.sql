begin;
create function pg_temp.readiness_assert(value boolean, description text) returns void language plpgsql as $$
begin
 if value is distinct from true then raise exception 'Readiness assertion: %',description; end if;
end $$;

insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
values ('98000000-0000-0000-0000-000000000001','private@example.invalid',null,'{"full_name":"Private fixture"}'),
 ('98000000-0000-0000-0000-000000000002','outsider@example.invalid',now(),'{}'),
 ('98000000-0000-0000-0000-000000000003','manager@example.invalid',now(),'{}');
insert into public.user_roles(user_id,role,approved) values('98000000-0000-0000-0000-000000000003','admin',true);
select set_config('readiness.profile',(select public_id::text from dz_private.marketplace_profiles
 where user_id='98000000-0000-0000-0000-000000000001'),true);
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(public.marketplace_public_profile(current_setting('readiness.profile')::uuid) is null,
 'Unverified signup profile is private');
reset role;
update auth.users set email_confirmed_at=now() where id='98000000-0000-0000-0000-000000000001';
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(
 public.marketplace_public_profile(current_setting('readiness.profile')::uuid)->>'name' ~ '^DZ-[A-P]{12}$'
 and not (public.marketplace_public_profile(current_setting('readiness.profile')::uuid) ? 'email'),
 'Confirmed alias is public without identifier, email or provider metadata');
reset role;
insert into public.user_roles(user_id,role,approved) values('98000000-0000-0000-0000-000000000001','partner',true);
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert((public.marketplace_public_profile(current_setting('readiness.profile')::uuid)->>'carrier')::boolean,
 'The profile badge reflects an approved carrier role');
reset role;
update public.user_roles set approved=false where user_id='98000000-0000-0000-0000-000000000001';
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(not (public.marketplace_public_profile(current_setting('readiness.profile')::uuid)->>'carrier')::boolean,
 'Revoked carrier approval removes the public badge');

set local role authenticated;
set local request.jwt.claims='{"sub":"98000000-0000-0000-0000-000000000001","email":"private@example.invalid"}';
select set_config('readiness.request',public.submit_customer_inquiry('98100000-0000-0000-0000-000000000001',
 'Fixture pickup','Fixture delivery','Confidential request notes','Fixture owner')::text,true);
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request'))->>'description'='Confidential request notes',
 'The stable reference works immediately for the owner without publication');
select public.save_marketplace_profile(null,false);
reset role;
update auth.users set email_confirmed_at=now() where id='98000000-0000-0000-0000-000000000001';
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(public.marketplace_public_profile(current_setting('readiness.profile')::uuid) is null,
 'User visibility preference survives another email confirmation');
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request')) is null,
 'Anonymous readers cannot resolve unpublished references');
set local role authenticated;
set local request.jwt.claims='{"sub":"98000000-0000-0000-0000-000000000002"}';
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request')) is null,
 'Another authenticated user cannot resolve unpublished references');
reset role;
update public.transport_inquiries set status='awaiting_carrier_offer' where reference=current_setting('readiness.request')::uuid;
select set_config('readiness.inquiry',(select id::text from public.transport_inquiries
 where reference=current_setting('readiness.request')::uuid),true);
set local role authenticated;
set local request.jwt.claims='{"sub":"98000000-0000-0000-0000-000000000003","aal":"aal2"}';
select set_config('readiness.load',public.publish_marketplace_request(current_setting('readiness.inquiry')::uuid,
 'pallet','SI','DE',true,true,null,null,'{"summary":"Reviewed pallets"}')::text,true);
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request'))=
 jsonb_build_object('load_id',current_setting('readiness.load')::uuid),'Public reference resolves only to the reviewed listing');
select pg_temp.readiness_assert(public.marketplace_load_detail(current_setting('readiness.load')::uuid)->>'description'='Reviewed pallets',
 'Public listing uses the reviewed summary rather than request notes');
reset role;
update public.transport_inquiries set status='cancelled' where reference=current_setting('readiness.request')::uuid;
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request')) is null
 and public.marketplace_load_detail(current_setting('readiness.load')::uuid) is null,
 'Cancelled requests disappear from both public routes');
set local role authenticated;
set local request.jwt.claims='{"sub":"98000000-0000-0000-0000-000000000001"}';
select pg_temp.readiness_assert(public.transport_request_page(current_setting('readiness.request'))->>'state'='cancelled'
 and public.marketplace_load_detail(current_setting('readiness.load')::uuid)->>'state'='cancelled',
 'Owner retains access to the cancelled request and its existing link');
rollback;
