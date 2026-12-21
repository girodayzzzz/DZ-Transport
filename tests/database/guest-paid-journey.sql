-- A single guest request crosses the real database RPCs. Stripe and mail outcomes
-- are simulated at their service-role boundary. Nothing is sent outside PostgreSQL.
begin;
update dz_private.payment_settings set enabled=true;

create function pg_temp.check_journey(ok boolean,message text) returns void language plpgsql as $$
begin
 if ok is distinct from true then raise exception 'Guest paid journey: %',message; end if;
end $$;

insert into auth.users(id,email,email_confirmed_at,phone) values
 ('65000000-0000-0000-0000-000000000001','guest-buyer@example.invalid',now(),'+38640123451'),
 ('65000000-0000-0000-0000-000000000002','guest-manager@example.invalid',now(),'+38640123452'),
 ('65000000-0000-0000-0000-000000000003','guest-carrier-a@example.invalid',now(),'+38640123453'),
 ('65000000-0000-0000-0000-000000000004','guest-carrier-b@example.invalid',now(),'+38640123454');
insert into public.user_roles(user_id,role,approved) values
 ('65000000-0000-0000-0000-000000000002','admin',true),
 ('65000000-0000-0000-0000-000000000003','partner',true),
 ('65000000-0000-0000-0000-000000000004','partner',true);
insert into public.companies(owner_id,name,coverage,services) values
 ('65000000-0000-0000-0000-000000000003','Synthetic Carrier A','SI','Cargo'),
 ('65000000-0000-0000-0000-000000000004','Synthetic Carrier B','SI','Cargo');

set local role service_role;
select public.ingest_guest_inquiry('DZT-20261221-PAID01',repeat('8',64),'guest-buyer@example.invalid',
 'Murska Sobota · 9000 · SI','Maribor · 2000 · SI','pallet',
 '{"language":"sl","contact":{"email":"guest-buyer@example.invalid"},"pickup":{"pickupAddress":"Private Street 12"}}');
do $$
declare job record;
begin
 select * into strict job from public.claim_transport_journey_email() where event='inquiry_received';
 perform public.finish_transport_email(job.id,job.lease_id,false);
end $$;
reset role;
select set_config('paid_guest.inquiry',(select inquiry_id::text from dz_private.guest_receipts
 where client_reference='DZT-20261221-PAID01'),true);
select set_config('paid_guest.reference',(select reference::text from public.transport_inquiries
 where id=current_setting('paid_guest.inquiry')::uuid),true);
select pg_temp.check_journey((select count(*)=1 from dz_private.email_alerts
 where inquiry_id=current_setting('paid_guest.inquiry')::uuid and event='inquiry_received'
 and delivered_at is null and attempts=1),'failed email retained exactly one retryable notice');

set local role anon;
select pg_temp.check_journey(public.transport_request_page('DZT-20261221-PAID01') is null
 and not has_function_privilege('anon','public.redeem_guest_inquiry_claim(text,uuid)','execute'),
 'public receipt does not disclose or grant ownership');

set local role authenticated;
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000002","aal":"aal2"}';
select set_config('paid_guest.load',public.approve_publish_marketplace_request(
 current_setting('paid_guest.inquiry')::uuid,'pallet','SI','SI',false,null,null,
 jsonb_build_object('summary','One crate','pickup_city','Murska Sobota','delivery_city','Maribor',
 'pickup_date',(now() at time zone 'Europe/Ljubljana')::date+2))::text,true);

set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('paid_guest.load')::uuid,
 20000,'EUR','VAT',current_date+2,'free','Morning','Terms A');
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000004","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('paid_guest.load')::uuid,
 25000,'EUR','VAT',current_date+2,'free','Afternoon','Terms B');
select pg_temp.check_journey(
 public.marketplace_load_detail(current_setting('paid_guest.load')::uuid)#>>'{my_bid,conditions}'='Terms B'
 and public.marketplace_load_detail(current_setting('paid_guest.load')::uuid)::text not like '%Terms A%'
 and not exists(select from public.marketplace_customer_offers(0,current_setting('paid_guest.load')::uuid)),
 'competing carrier can see only its own bid');

set local role service_role;
select pg_temp.check_journey(public.issue_guest_inquiry_claim('DZT-20261221-PAID01','guest-buyer@example.invalid',
 repeat('e',64)) is not null,'claim issued after both offers');
select pg_temp.check_journey(public.redeem_guest_inquiry_claim(repeat('e',64),'65000000-0000-0000-0000-000000000004')
 is null,'wrong account cannot claim');
select pg_temp.check_journey(public.redeem_guest_inquiry_claim(repeat('e',64),'65000000-0000-0000-0000-000000000001')
 =current_setting('paid_guest.inquiry')::uuid,'owner can claim');
select pg_temp.check_journey(public.redeem_guest_inquiry_claim(repeat('e',64),'65000000-0000-0000-0000-000000000001')
 is null,'claim is not reusable');

set local role authenticated;
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000001","aal":"aal1"}';
select pg_temp.check_journey((select count(*)=2 from public.marketplace_customer_offers(0,current_setting('paid_guest.load')::uuid)
 where actionable),'claimed inquiry exposes both bids to owner');
select set_config('paid_guest.winner',(select id::text from public.marketplace_customer_offers(0,current_setting('paid_guest.load')::uuid)
 where amount_minor=20000),true);
select set_config('paid_guest.loser',(select id::text from public.marketplace_customer_offers(0,current_setting('paid_guest.load')::uuid)
 where amount_minor=25000),true);
select public.v8_begin_checkout('quote',current_setting('paid_guest.winner')::uuid,'65100000-0000-0000-0000-000000000001');
-- Closing or returning from Checkout sends no paid event. The same offer must resume the existing reservation.
select pg_temp.check_journey(public.v8_begin_checkout('quote',current_setting('paid_guest.winner')::uuid,
 '65100000-0000-0000-0000-000000000002')='65100000-0000-0000-0000-000000000001','interrupted checkout resumes');
select pg_temp.check_journey((select state='checkout_pending' from public.transport_payments
 where id='65100000-0000-0000-0000-000000000001')
 and not exists(select from public.transport_orders)
 and not exists(select from public.transport_conversations),'checkout return does not pay, assign or unlock chat');
do $$ begin
 begin
  perform public.v8_begin_checkout('quote',current_setting('paid_guest.loser')::uuid,'65100000-0000-0000-0000-000000000003');
  raise exception 'A competing quote was reserved' using errcode='XX000';
 exception when raise_exception then
  if sqlerrm<>'Payment already reserved' then raise; end if;
 end;
end $$;

set local role service_role;
select public.v8_payment_event('evt_test_guest_checkout','65100000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_test_guest","amount":20000,"currency":"eur","intent":"pi_test_guest","charge":"ch_test_guest"}');
select public.v8_payment_event('evt_test_guest_checkout','65100000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_test_guest","amount":20000,"currency":"eur","intent":"pi_test_guest","charge":"ch_test_guest"}');

set local role authenticated;
select set_config('paid_guest.chat',(select id::text from public.transport_conversations),true);
select public.send_transport_message(current_setting('paid_guest.chat')::uuid,
 '65200000-0000-0000-0000-000000000001','Pickup time confirmed by customer');
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000003","aal":"aal1"}';
select pg_temp.check_journey((select count(*)=1 from public.transport_messages),'assigned carrier can read customer message');
select public.send_transport_message(current_setting('paid_guest.chat')::uuid,
 '65200000-0000-0000-0000-000000000002','Pickup time confirmed by carrier');
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000004","aal":"aal1"}';
select pg_temp.check_journey(not exists(select from public.transport_conversations)
 and not exists(select from public.transport_messages),'competing carrier cannot read private chat');
set local request.jwt.claims='{"sub":"65000000-0000-0000-0000-000000000001","aal":"aal1"}';
select pg_temp.check_journey((select count(*)=2 from public.transport_messages),'customer sees the reply');

reset role;
select pg_temp.check_journey(
 (select count(*)=1 from public.transport_orders where inquiry_id=current_setting('paid_guest.inquiry')::uuid)
 and (select count(*)=1 from public.transport_assignments a join public.transport_orders o on o.id=a.order_id
      where o.inquiry_id=current_setting('paid_guest.inquiry')::uuid and a.partner_id='65000000-0000-0000-0000-000000000003')
 and (select count(*)=1 from dz_private.stripe_events where event_id='evt_test_guest_checkout'),
 'repeated payment event produced one booking and one winning carrier');
rollback;
