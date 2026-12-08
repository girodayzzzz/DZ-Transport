begin;
insert into auth.users values
 ('18100000-0000-0000-0000-000000000001','owner@example.invalid',now()),
 ('18100000-0000-0000-0000-000000000002','other@example.invalid',now()),
 ('18100000-0000-0000-0000-000000000003','manager@example.invalid',now()),
 ('18100000-0000-0000-0000-000000000004','carrier@example.invalid',now()),
 ('18100000-0000-0000-0000-000000000005','owner@example.invalid',null);
insert into public.user_roles(user_id,role,approved) values
 ('18100000-0000-0000-0000-000000000003','admin',true),
 ('18100000-0000-0000-0000-000000000004','partner',true);
insert into public.companies(owner_id,name,coverage,services) values
 ('18100000-0000-0000-0000-000000000004','Fixture carrier','SI','Test transport');
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,status)
select ('18200000-0000-0000-0000-00000000000'||n)::uuid,null,'owner@example.invalid',
 'Fixture pickup','Fixture delivery','Fixture cargo',
 'new_inquiry'::public.transport_status
from generate_series(2,8) n;
insert into dz_private.guest_receipts(client_reference,inquiry_id,network_key,payload,created_at)
select 'DZT-20261126-TEST0'||n,('18200000-0000-0000-0000-00000000000'||n)::uuid,
 repeat('b',64),'{"contact":{"email":"Owner@Example.invalid"},"language":"de"}',now()-interval '10 days'
from generate_series(2,8) n;

set local role service_role;
select public.ingest_guest_inquiry('DZT-20261126-TEST01',repeat('a',64),'owner@example.invalid','Fixture pickup','Fixture delivery',
 'Fixture cargo','{"contact":{"email":"Owner@Example.invalid"},"language":"de"}');
reset role;
select set_config('claim.test.input_id',(select inquiry_id::text from dz_private.guest_receipts where client_reference='DZT-20261126-TEST01'),true);
set local role authenticated;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000003","aal":"aal2"}';
select public.advance_transport(current_setting('claim.test.input_id')::uuid,'under_review');
select public.advance_transport(current_setting('claim.test.input_id')::uuid,'awaiting_carrier_offer');
select public.prepare_customer_offer(current_setting('claim.test.input_id')::uuid,50000,'EUR','Fixture VAT',current_date+2,45000,0);
select public.advance_transport(current_setting('claim.test.input_id')::uuid,'offer_sent');
select set_config('claim.test.quote',(select id::text from public.transport_quotes where inquiry_id=current_setting('claim.test.input_id')::uuid),true);
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if exists(select from public.transport_inquiries where origin='Fixture pickup')
  or public.booking_offer_details(current_setting('claim.test.quote')::uuid) is not null
  or has_function_privilege('authenticated','public.redeem_guest_inquiry_claim(text,uuid)','execute')
  or has_function_privilege('anon','public.issue_guest_inquiry_claim(text,text,text,text)','execute')
 then raise exception 'Premature access'; end if;
end $$;

reset role;
set local role service_role;
do $$
declare owner uuid:='18100000-0000-0000-0000-000000000001';
begin
 if public.issue_guest_inquiry_claim('DZT-20261126-TEST01','wrong@example.invalid',repeat('1',64),repeat('a',64)) is not null
 then raise exception 'Issued to a wrong address'; end if;
 if public.issue_guest_inquiry_claim('DZT-20261126-TEST01','owner@example.invalid',repeat('1',64))->>'language' is distinct from 'de'
 then raise exception 'No link for existing guest inquiry'; end if;
 if public.issue_guest_inquiry_claim('DZT-20261126-TEST01','owner@example.invalid',repeat('2',64)) is not null
  or public.issue_guest_inquiry_claim('DZT-20261126-TEST01','owner@example.invalid',repeat('2',64),repeat('a',64)) is not null
 then raise exception 'Initial submission retry or resend cooldown was bypassed'; end if;
 if public.redeem_guest_inquiry_claim(repeat('1',64),'18100000-0000-0000-0000-000000000002') is not null
  or public.redeem_guest_inquiry_claim(repeat('1',64),'18100000-0000-0000-0000-000000000005') is not null
 then raise exception 'Wrong or unverified account linked'; end if;
 if public.redeem_guest_inquiry_claim(repeat('1',64),owner) is distinct from current_setting('claim.test.input_id')::uuid
  or public.redeem_guest_inquiry_claim(repeat('1',64),owner) is not null
 then raise exception 'Claim failed or replay succeeded'; end if;
 perform public.issue_guest_inquiry_claim('DZT-20261126-TEST02','owner@example.invalid',repeat('2',64));
 perform public.issue_guest_inquiry_claim('DZT-20261126-TEST03','owner@example.invalid',repeat('3',64));
 perform public.issue_guest_inquiry_claim('DZT-20261126-TEST04','owner@example.invalid',repeat('4',64));
end $$;
reset role;

update dz_private.guest_inquiry_claims set expires_at=now()-interval '1 minute',issued_at=now()-interval '3 minutes',window_count=3 where token_hash=repeat('2',64);
update dz_private.guest_inquiry_claims set issued_at=now()-interval '3 minutes' where token_hash=repeat('3',64);
update public.transport_inquiries set status='cancelled' where id='18200000-0000-0000-0000-000000000004';
update public.transport_inquiries set contact_email='other@example.invalid' where id='18200000-0000-0000-0000-000000000005';
insert into public.transport_quotes(inquiry_id,amount_minor,currency,vat_treatment,valid_until,status)
values ('18200000-0000-0000-0000-000000000006',10000,'EUR','VAT',current_date,'accepted');
insert into public.transport_orders(inquiry_id,quote_id)
select inquiry_id,id from public.transport_quotes where inquiry_id='18200000-0000-0000-0000-000000000006';

insert into dz_private.quick_deals(inquiry_id,cargo_category,pickup_region,delivery_region,pickup_window,delivery_window,
 vehicle_requirements,weight_kg,dimensions,carrier_minor,currency,vat_treatment,eligibility_requirements,expires_at,
 reserved_partner,reserved_until)
values('18200000-0000-0000-0000-000000000007','Cargo','SI','DE',daterange(current_date,current_date+1),
 daterange(current_date+1,current_date+2),'Van',100,'Fixture',45000,'EUR','VAT','Fixture eligibility',now()+interval '1 day',
 '18100000-0000-0000-0000-000000000004',now()+interval '1 hour');
insert into public.transport_payments(inquiry_id,kind,gross_minor,terms,expires_at)
values('18200000-0000-0000-0000-000000000008','quote',50000,'{}',now()+interval '1 hour');

set local role service_role;
do $$
declare owner uuid:='18100000-0000-0000-0000-000000000001';
begin
 if public.redeem_guest_inquiry_claim(repeat('2',64),owner) is not null
  or public.redeem_guest_inquiry_claim(repeat('4',64),owner) is not null
  or public.issue_guest_inquiry_claim('DZT-20261126-TEST05','other@example.invalid',repeat('5',64)) is not null
  or public.issue_guest_inquiry_claim('DZT-20261126-TEST06','owner@example.invalid',repeat('6',64)) is not null
  or public.issue_guest_inquiry_claim('DZT-20261126-TEST07','owner@example.invalid',repeat('7',64)) is not null
  or public.issue_guest_inquiry_claim('DZT-20261126-TEST08','owner@example.invalid',repeat('8',64)) is not null
 then raise exception 'Expired, cancelled, changed-email or booked inquiry was claimable'; end if;
 if public.issue_guest_inquiry_claim('DZT-20261126-TEST02','owner@example.invalid',repeat('e',64),repeat('a',64)) is not null
 then raise exception 'Per-inquiry cap failed'; end if;
 if public.issue_guest_inquiry_claim('DZT-20261126-TEST03','owner@example.invalid',repeat('c',64),repeat('a',64)) is null
  or public.redeem_guest_inquiry_claim(repeat('3',64),owner) is not null
  or public.redeem_guest_inquiry_claim(repeat('c',64),owner) is distinct from '18200000-0000-0000-0000-000000000003'::uuid
 then raise exception 'Resend did not rotate token for inquiry without offers'; end if;
end $$;

reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000003","aal":"aal2"}';
do $$
begin
 begin
  perform public.record_guest_acceptance(current_setting('claim.test.quote')::uuid,'Fixture manual acceptance');
  raise exception 'Admin can still record guest acceptance' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if not exists(select from public.transport_inquiries where id=current_setting('claim.test.input_id')::uuid)
  or public.booking_offer_details(current_setting('claim.test.quote')::uuid)->>'legacy_guest_offer' is distinct from 'true'
  or exists(select from public.transport_conversations)
 then raise exception 'Claimed request missing, quote missing or chat opened before assignment'; end if;
 perform public.accept_customer_offer(current_setting('claim.test.quote')::uuid);
end $$;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000003","aal":"aal2"}';
select public.advance_transport('18200000-0000-0000-0000-000000000003','under_review');
select public.advance_transport('18200000-0000-0000-0000-000000000003','awaiting_carrier_offer');
select public.prepare_customer_offer('18200000-0000-0000-0000-000000000003',50000,'EUR','Fixture VAT',current_date+2,45000,0);
select public.advance_transport('18200000-0000-0000-0000-000000000003','offer_sent');
select public.propose_carrier_fee_terms(id,'18100000-0000-0000-0000-000000000004')
from public.transport_orders where inquiry_id=current_setting('claim.test.input_id')::uuid;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000004","aal":"aal1"}';
select public.confirm_carrier_fee_terms(id,45000,'EUR','free') from public.carrier_fee_terms;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000003","aal":"aal2"}';
select public.assign_transport(id,'18100000-0000-0000-0000-000000000004','Fixture assignment')
from public.transport_orders where inquiry_id=current_setting('claim.test.input_id')::uuid;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.transport_conversations)<>1 then raise exception 'Assigned guest chat missing'; end if;
end $$;
set local request.jwt.claims='{"sub":"18100000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if exists(select from public.transport_inquiries where origin='Fixture pickup')
  or exists(select from public.transport_quotes) or exists(select from public.transport_conversations)
 then raise exception 'Unrelated user has access'; end if;
end $$;
reset role;
do $$
begin
 if not exists(select from dz_private.email_alerts e join public.transport_quotes q on q.id=e.quote_id
  where q.inquiry_id='18200000-0000-0000-0000-000000000003' and e.recipient_id='18100000-0000-0000-0000-000000000001')
 then raise exception 'Offer for the claimed record did not use the existing email queue'; end if;
end $$;
rollback;
