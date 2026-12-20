begin;
insert into auth.users values
 ('15000000-0000-0000-0000-000000000001','owner@example.invalid',now()),
 ('15000000-0000-0000-0000-000000000002','first@example.invalid',now()),
 ('15000000-0000-0000-0000-000000000003','second@example.invalid',now()),
 ('15000000-0000-0000-0000-000000000004','admin@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('15000000-0000-0000-0000-000000000002','partner',true),
 ('15000000-0000-0000-0000-000000000003','partner',true),
 ('15000000-0000-0000-0000-000000000004','admin',true);
update auth.users set phone='+38640123456' where id in (select user_id from public.user_roles where role='partner' and approved);
insert into public.companies(owner_id,name,coverage,services)
 select user_id,'Carrier '||right(user_id::text,1),'SI','Transport' from public.user_roles where role='partner';
insert into public.transport_inquiries(id,customer_id,contact_name,contact_email,origin,destination,description,status)
select id,'15000000-0000-0000-0000-000000000001','Private Person','owner@example.invalid',
 'Secret Lane 42','Hidden Street 17','Private note at 46.055123,14.515123','awaiting_carrier_offer'
from (values ('15100000-0000-0000-0000-000000000001'::uuid),('15100000-0000-0000-0000-000000000002'::uuid),
 ('15100000-0000-0000-0000-000000000003'::uuid)) as fixture(id);
insert into dz_private.published_loads(inquiry_id,public_id,category,origin_country,destination_country,published)
select id, replace(id::text,'15100000','15200000')::uuid,'cargo','SI','DE',true from public.transport_inquiries;
insert into dz_private.load_questions(inquiry_id,question,public_submission,question_public)
values ('15100000-0000-0000-0000-000000000001','Can I collect at Secret Lane 42?',true,true);

set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000004","aal":"aal2"}';
do $$
begin
 begin
  perform public.publish_marketplace_request('15100000-0000-0000-0000-000000000001','cargo','SI','DE',true,true,null,null,
   '{"summary":"Pallet at Secret Lane 42"}');
  raise exception 'An exact address was published' using errcode='XX000';
 exception when raise_exception then null; end;
 begin
  perform public.publish_marketplace_request('15100000-0000-0000-0000-000000000001','cargo','SI','DE',true,true,null,null,
   jsonb_build_object('photos',jsonb_build_array(encode(decode('ffd8ffe100024142ffd9','hex'),'base64'))));
  raise exception 'JPEG metadata was published' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
select public.publish_marketplace_request('15100000-0000-0000-0000-000000000001','cargo','SI','DE',true,true,
 'SI-1159149461','DE-1159151529',jsonb_build_object('summary','Two pallets','pickup_postal','1000','pickup_date',current_date+28,
  'delivery_city','Potsdam','weight_kg',350,'length_cm',120));

set local role anon;
set local request.jwt.claims='{"role":"anon"}';
do $$
declare load_id constant uuid:='15200000-0000-0000-0000-000000000001'; public_row jsonb;
begin
 public_row:=public.marketplace_load_detail(load_id);
 if public_row->>'description' is distinct from 'Two pallets' or public_row->>'pickup_postal' is distinct from '1000'
  or public_row->>'weight_kg' is distinct from '350' or public_row->>'delivery_postal' is not null
  or public_row->>'delivery_city' is distinct from 'Potsdam'
  or public_row::text ~ '(Secret Lane|Hidden Street|owner@example|Private Person|46.055123)'
  or public_row ?| array['contact_email','pickup_address','delivery_address','pickup_coordinates','inquiry_id']
  or exists(select 1 from public.public_load_questions(load_id))
 then raise exception 'Invalid anonymous projection'; end if;
 if has_function_privilege('anon','public.marketplace_request_access(uuid)','execute')
  or has_function_privilege('anon','public.cancel_marketplace_request(uuid)','execute')
 then raise exception 'Anonymous has private RPC access'; end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
declare load_id constant uuid:='15200000-0000-0000-0000-000000000001';
begin
 if public.marketplace_request_access(load_id) is not null
  or exists(select 1 from public.transport_inquiries)
  or exists(select 1 from public.marketplace_customer_offers(0,load_id))
  or not (public.marketplace_load_detail(load_id)->>'can_bid')::boolean then
  raise exception 'Incorrect pre-confirmation carrier access'; end if;
 if (select pickup_date from public.marketplace_loads_with_dates() where marketplace_loads_with_dates.load_id=
  '15200000-0000-0000-0000-000000000001') is distinct from (current_date+28)
 then raise exception 'The carrier board did not expose the reviewed pickup date'; end if;
end $$;
select public.ask_load_question('15200000-0000-0000-0000-000000000001',true,'Are the pallets stackable?');
select public.submit_marketplace_offer('15200000-0000-0000-0000-000000000001',20000,'EUR','VAT included',current_date+2,'free','Monday','Standard transport');
select public.submit_marketplace_offer('15200000-0000-0000-0000-000000000002',21000,'EUR','VAT included',current_date+2,'free','Monday','Standard transport');
select public.submit_marketplace_offer('15200000-0000-0000-0000-000000000003',25000,'EUR','VAT included',current_date+2,'free','Monday','Standard transport');
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.submit_marketplace_offer('15200000-0000-0000-0000-000000000001',22000,'EUR','VAT included',current_date+2,'free','Tuesday','Standard transport');

set local role service_role;
do $$
declare work record;
begin
 select * into strict work from public.claim_transport_journey_email() where event='first_marketplace_offer';
 if work.email is distinct from 'owner@example.invalid' or work.event is distinct from 'first_marketplace_offer'
  or work.load_id is null or work.reference is null
 then raise exception 'Incorrect offer email recipient or destination'; end if;
 perform public.finish_transport_email(work.id,gen_random_uuid(),true);
 if public.portal_email_target(work.id,gen_random_uuid()) is not null then raise exception 'Stale email lease has a destination'; end if;
 perform public.finish_transport_email(work.id,work.lease_id,true);
 if has_function_privilege('authenticated','public.claim_transport_email()','execute') then
  raise exception 'Authenticated role can claim private email recipients'; end if;
end $$;
set local role authenticated;

set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare load_id constant uuid:='15200000-0000-0000-0000-000000000001'; winner uuid; loser uuid;
begin
 if public.marketplace_request_access(load_id)->>'pickup_address' is distinct from 'Secret Lane 42'
  or (select count(*) from public.marketplace_customer_offers(0,load_id))<>2 then
  raise exception 'Owner cannot see address and compare both offers'; end if;
 if (select count(*) from public.notifications where event='portal_offer'
  and inquiry_id='15100000-0000-0000-0000-000000000001')<>2 then raise exception 'Expected one notification per visible bid'; end if;
 select id into strict winner from public.marketplace_customer_offers(0,load_id) where amount_minor=20000;
 select id into strict loser from public.marketplace_customer_offers(0,load_id) where amount_minor=22000;
 perform public.decide_marketplace_offer(loser,false);
 perform public.decide_marketplace_offer(winner,true);
 perform public.decide_marketplace_offer(winner,true);
 if exists(select 1 from public.marketplace_loads_with_dates()) then
  raise exception 'Customer can use carrier-only board'; end if;
 if (select count(*) from public.transport_orders)<>1 or public.marketplace_request_access(load_id)->>'chat_id' is null then
  raise exception 'Acceptance did not create one order and chat'; end if;
 begin
  perform public.cancel_marketplace_request(load_id);
  raise exception 'Direct cancellation after booking' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
select public.cancel_marketplace_request('15200000-0000-0000-0000-000000000002');
select public.cancel_marketplace_request('15200000-0000-0000-0000-000000000002');
do $$
declare load_id constant uuid:='15200000-0000-0000-0000-000000000002'; bid uuid;
begin
 select id into strict bid from public.marketplace_customer_offers(0,load_id) where status='withdrawn';
 if public.marketplace_load_detail(load_id)->>'state'<>'cancelled' then raise exception 'Cancellation did not close the listing'; end if;
 begin
  perform public.decide_marketplace_offer(bid,true);
  raise exception 'Cancelled quote could be accepted' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;

-- Only the assigned carrier gets exact addresses and chat, even if everyone knows the public ID.
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if public.marketplace_request_access('15200000-0000-0000-0000-000000000001') is not null then
  raise exception 'Other carrier sees the private order'; end if;
 begin
  perform public.submit_marketplace_offer('15200000-0000-0000-0000-000000000002',20000,'EUR','VAT included',current_date+2,'free','Monday','Terms');
  raise exception 'Cancelled request could receive a bid' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
declare access jsonb:=public.marketplace_request_access('15200000-0000-0000-0000-000000000001');
begin
 if access->>'delivery_address' is distinct from 'Hidden Street 17' or access->>'chat_id' is null
  or access->>'description' is not null or exists(select 1 from public.transport_inquiries) then
  raise exception 'Incorrect confirmed carrier access'; end if;
end $$;

-- The message preview uses participant RLS and the mail worker never receives the message body.
select set_config('test.conversation_id',(public.marketplace_request_access('15200000-0000-0000-0000-000000000001')->>'chat_id'),true);
select public.send_transport_message(current_setting('test.conversation_id')::uuid,
 '15800000-0000-0000-0000-000000000001','Private test message');
select public.send_transport_message(current_setting('test.conversation_id')::uuid,
 '15800000-0000-0000-0000-000000000002','A follow-up message');
select public.send_transport_message(current_setting('test.conversation_id')::uuid,
 '15800000-0000-0000-0000-000000000002','A follow-up message');
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if exists(select from public.transport_inbox_latest(array[current_setting('test.conversation_id')::uuid])) then
  raise exception 'Other carrier sees inbox preview'; end if;
end $$;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.transport_inbox_latest(array[current_setting('test.conversation_id')::uuid]))<>1 then
  raise exception 'Owner cannot see latest inbox preview'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from dz_private.email_alerts where event='message')<>1 then
  raise exception 'Message alert was duplicated'; end if;
end $$;
update dz_private.email_alerts set next_attempt_at=now()-interval '1 second' where event='message';
set local role service_role;
do $$
declare work record;
begin
 select * into strict work from public.claim_transport_email();
 if work.email is distinct from 'owner@example.invalid' or work.event is distinct from 'message'
  or to_jsonb(work) ? 'body' or public.portal_email_target(work.id,work.lease_id) is distinct from
   'chat-'||current_setting('test.conversation_id')
 then raise exception 'Incorrect or overly detailed message email claim'; end if;
 perform public.finish_transport_email(work.id,work.lease_id,true);
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare chat uuid:=current_setting('test.conversation_id')::uuid; oldest uuid; newest uuid;
begin
 select id into oldest from public.transport_messages where conversation_id=chat order by created_at,id limit 1;
 select id into newest from public.transport_messages where conversation_id=chat order by created_at desc,id desc limit 1;
 if (select count(*) from public.notifications where conversation_id=chat and read_at is null)<>2
 then raise exception 'Message retries duplicated the notification'; end if;
 perform public.mark_portal_notifications_read();
 if (select count(*) from public.notifications where conversation_id=chat and read_at is null)<>2
 then raise exception 'Marking platform notices also marked private messages'; end if;
 perform public.mark_portal_conversation_read(chat,oldest);
 if (select count(*) from public.notifications where conversation_id=chat and read_at is null)<>1
 then raise exception 'Read marker moved beyond the loaded message'; end if;
 perform public.mark_portal_conversation_read(chat,newest);
 perform public.mark_portal_conversation_read(chat,newest);
 if exists(select from public.notifications where conversation_id=chat and read_at is null)
 then raise exception 'Read marker was not persisted'; end if;
 if exists(select from public.portal_admin_work()) then raise exception 'Customer can read the administrative queue'; end if;
end $$;

-- Simulate payment events inside the database only.
reset role;
update dz_private.payment_settings set enabled=true;
set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
select public.v8_begin_checkout('quote',id,'15300000-0000-0000-0000-000000000001')
 from public.marketplace_customer_offers(0,'15200000-0000-0000-0000-000000000003');
do $$
begin
 begin
  perform public.cancel_marketplace_request('15200000-0000-0000-0000-000000000003');
  raise exception 'Pending checkout was bypassed' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if public.marketplace_request_access('15200000-0000-0000-0000-000000000003') is not null then
  raise exception 'Checkout alone disclosed exact addresses'; end if;
end $$;
reset role;
select public.v8_payment_event('evt_detail_failed','15300000-0000-0000-0000-000000000001','payment_failed',
 '{"session":"cs_test_detail","amount":25000,"currency":"eur"}');
select public.v8_payment_event('evt_detail_failed','15300000-0000-0000-0000-000000000001','payment_failed',
 '{"session":"cs_test_detail","amount":25000,"currency":"eur"}');
set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
begin
 if exists(select from public.portal_admin_work('paymentIssues')) then raise exception 'Queue bypassed administrator MFA'; end if;
end $$;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000004","aal":"aal2"}';
do $$
begin
 if exists(select from public.transport_messages where conversation_id=current_setting('test.conversation_id')::uuid)
  or exists(select from public.notifications where conversation_id=current_setting('test.conversation_id')::uuid)
 then raise exception 'Administrator can see private messages or their notifications'; end if;
 if not exists(select from public.portal_admin_work('paymentIssues') where id='15300000-0000-0000-0000-000000000001')
 then raise exception 'Failed Stripe payment absent from the administrative queue'; end if;
 if not exists(select from public.portal_admin_work('paymentIssues') w
  join public.transport_payments p on p.id=w.id
  join public.transport_inquiries i on i.id=p.inquiry_id
  where w.id='15300000-0000-0000-0000-000000000001' and w.submitted_at=i.created_at)
 then raise exception 'Queue age must use the inquiry submission time'; end if;
 if (select count(*) from public.notifications where event='portal_payment' and target_state='payment_failed'
   and payment_id='15300000-0000-0000-0000-000000000001')<>1
 then raise exception 'Wrong number of failed payment notices: %',(select count(*) from public.notifications where event='portal_payment' and target_state='payment_failed'
   and payment_id='15300000-0000-0000-0000-000000000001'); end if;
end $$;
reset role;
select public.v8_payment_event('evt_detail_paid','15300000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_test_detail","intent":"pi_detail","charge":"ch_detail","amount":25000,"currency":"eur","stripe_fee":50}');
set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if public.marketplace_request_access('15200000-0000-0000-0000-000000000003')->>'pickup_address' is distinct from 'Secret Lane 42'
  or public.marketplace_request_access('15200000-0000-0000-0000-000000000003')->>'chat_id' is null then
  raise exception 'Paid confirmed order did not unlock the selected carrier'; end if;
end $$;

-- Verify that only booking participants can exchange evidence, and that ratings
-- are bound to one completed transport and the carrier's visible public profile.
reset role;
update public.transport_inquiries set status='delivered' where id='15100000-0000-0000-0000-000000000001';
insert into dz_private.marketplace_profiles(user_id,public_id,display_name,visible)
values('15000000-0000-0000-0000-000000000002','15400000-0000-0000-0000-000000000001','Test carrier',true)
 on conflict(user_id) do update set public_id=excluded.public_id,display_name=excluded.display_name,visible=excluded.visible;
select set_config('test.order_id',(select id::text from public.transport_orders
 where inquiry_id='15100000-0000-0000-0000-000000000001'),true);
set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 begin
  perform public.rate_completed_carrier(current_setting('test.order_id')::uuid,5::smallint);
  raise exception 'Review before completion' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000002","aal":"aal1"}';
select public.upload_delivery_proof(current_setting('test.order_id')::uuid,'JVBERi10ZXN0');
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
declare booking uuid:=current_setting('test.order_id')::uuid;
begin
 if exists(select 1 from public.delivery_order_state(array[booking]))
  or public.download_delivery_proof(booking) is not null then
  raise exception 'Competing carrier can access proof'; end if;
 begin
  perform public.upload_delivery_proof(booking,'JVBERi10ZXN0');
  raise exception 'Competing carrier can upload' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
reset role;
update public.transport_inquiries set status='completed' where id='15100000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims='{"sub":"15000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare booking uuid:=current_setting('test.order_id')::uuid;
begin
 if public.download_delivery_proof(booking) is distinct from 'JVBERi10ZXN0' then
  raise exception 'Owner cannot download proof'; end if;
 perform public.rate_completed_carrier(booking,5::smallint);
 perform public.rate_completed_carrier(booking,1::smallint);
 if (select rating from public.delivery_order_state(array[booking])) is distinct from 5::smallint
 then raise exception 'Duplicate rating changed the recorded review'; end if;
end $$;
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
do $$
begin
 if public.marketplace_carrier_rating('15400000-0000-0000-0000-000000000001')
  is distinct from '{"count":1,"average":5.0}'::jsonb
  or has_function_privilege('anon','public.download_delivery_proof(uuid)','execute')
 then raise exception 'Incorrect public rating or private proof grants'; end if;
end $$;
rollback;
