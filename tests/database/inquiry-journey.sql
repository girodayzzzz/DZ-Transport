begin;
update dz_private.payment_settings set enabled=true;
insert into auth.users(id,email,email_confirmed_at) values
 ('27000000-0000-0000-0000-000000000001','owner@example.invalid',now()),
 ('27000000-0000-0000-0000-000000000002','manager@example.invalid',now()),
 ('27000000-0000-0000-0000-000000000003','a@example.invalid',now()),
 ('27000000-0000-0000-0000-000000000004','b@example.invalid',now()),
 ('27000000-0000-0000-0000-000000000005','operator@example.invalid',now()),
 ('27000000-0000-0000-0000-000000000006','pending@example.invalid',null),
 ('27000000-0000-0000-0000-000000000007','third-carrier@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('27000000-0000-0000-0000-000000000002','admin',true),
 ('27000000-0000-0000-0000-000000000003','partner',true),
 ('27000000-0000-0000-0000-000000000004','partner',true),
 ('27000000-0000-0000-0000-000000000005','operator',true),
 ('27000000-0000-0000-0000-000000000006','partner',false),
 ('27000000-0000-0000-0000-000000000007','partner',true);
update auth.users set phone='+38640123456' where id in (select user_id from public.user_roles where role='partner' and approved);
insert into public.companies(owner_id,name,coverage,services)
select id,email,'SI','Cargo' from auth.users where right(id::text,1) in ('3','4','7');
update auth.users set email_confirmed_at=now() where email='pending@example.invalid';
update auth.users set email_confirmed_at=now()+interval '1 second' where email='pending@example.invalid';

set local role service_role;
select set_config('journey.receipt',public.ingest_account_inquiry('DZT-20261212-TEST27',repeat('7',64),
 'contact@example.invalid','Ljubljana · 1000 · SI','Berlin · 10115 · DE','pallet',
 '{"language":"de","pickup":{"pickupAddress":"Private Way 77"},"cargo":{"items":[{"quantity":1}]}}',
 '27000000-0000-0000-0000-000000000001')::text,true);
do $$
begin
 if public.ingest_account_inquiry('DZT-20261212-TEST27',repeat('7',64),'contact@example.invalid','Ljubljana · 1000 · SI',
  'Berlin · 10115 · DE','pallet','{"language":"de","pickup":{"pickupAddress":"Private Way 77"},"cargo":{"items":[{"quantity":1}]}}',
  '27000000-0000-0000-0000-000000000001')::text is distinct from current_setting('journey.receipt')
 then raise exception 'Retry created a second receipt'; end if;
 begin
  perform public.ingest_guest_inquiry('DZT-20261212-TEST27',repeat('7',64),'contact@example.invalid','Ljubljana · 1000 · SI',
   'Berlin · 10115 · DE','pallet','{"language":"de","pickup":{"pickupAddress":"Private Way 77"},"cargo":{"items":[{"quantity":1}]}}');
  raise exception 'A guest looked up an account receipt' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
reset role;
select set_config('journey.inquiry',(select id::text from public.transport_inquiries where reference=current_setting('journey.receipt')::uuid),true);
do $$
begin
 if (select count(*) from dz_private.email_alerts where event='registration_confirmed')<>1
  or (select count(*) from dz_private.email_alerts where event='inquiry_received')<>1 then
  raise exception 'Intake and confirmed registration must enqueue distinct single notices';
 end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000005","aal":"aal2"}';
do $$
begin
 if public.transport_request_page(current_setting('journey.receipt')) is not null
  or public.manager_inquiry_metrics(30) is not null
  or public.manager_confirmed_registration('27000000-0000-0000-0000-000000000006') is not null then
  raise exception 'Operator saw an unrelated record';
 end if;
end $$;
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.save_carrier_route_digest(array['SI','DE','pallet','','','','',''],true,null,null,null);
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000004","aal":"aal1"}';
select public.save_carrier_route_digest(array['SI','FR','pallet','','','','',''],true,null,null,null);
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000002","aal":"aal2"}';
select set_config('journey.load',public.approve_publish_marketplace_request(current_setting('journey.inquiry')::uuid,
 'pallet','SI','DE',false,null,null,'{"summary":"One pallet","pickup_city":"Ljubljana","delivery_city":"Berlin"}')::text,true);
do $$
declare inquiry uuid:=current_setting('journey.inquiry')::uuid;
begin
 if public.manager_route_nudge(inquiry,false)<>1 or public.manager_route_nudge(inquiry,true)<>1
  or public.manager_route_nudge(inquiry,true)<>0 then raise exception 'Route match or deduplication failed'; end if;
 if not exists(select from public.manager_publication_times(array[inquiry]) where published_at>=now()) then
  raise exception 'Publication timestamp missing';
 end if;
end $$;

set local role service_role;
do $$
declare job record; saved_id uuid;
begin
 -- All three lifecycle notices were queued with no external sending.
 for k in 1..3 loop
  select * into strict job from public.claim_transport_journey_email();
  if job.event='route_nudge' and (job.email<>'a@example.invalid' or job.load_id::text<>current_setting('journey.load')) then
   raise exception 'Wrong carrier or listing';
  end if;
  if job.event='route_nudge' then
   saved_id:=job.id;
   perform public.finish_transport_email(job.id,job.lease_id,false);
  else
   perform public.finish_transport_email(job.id,job.lease_id,true);
  end if;
 end loop;
 if saved_id is null or exists(select from public.claim_transport_journey_email()) then
  raise exception 'Failed notice lost its retry lease';
 end if;
 perform set_config('journey.failed_mail',saved_id::text,true);
end $$;
reset role;
update dz_private.email_alerts set next_attempt_at=now() where id=current_setting('journey.failed_mail')::uuid;
set local role service_role;
do $$
declare job record;
begin
 select * into strict job from public.claim_transport_journey_email();
 if job.id::text<>current_setting('journey.failed_mail') then raise exception 'Retry changed delivery key'; end if;
 perform public.finish_transport_email(job.id,job.lease_id,true);
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('journey.load')::uuid,20000,'EUR','VAT',current_date+2,'free','Monday','Own terms A');
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000004","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('journey.load')::uuid,30000,'EUR','VAT',current_date+2,'free','Tuesday','Own terms B');
do $$
declare listing jsonb:=public.marketplace_load_detail(current_setting('journey.load')::uuid);
begin
 if listing#>>'{my_bid,conditions}' is distinct from 'Own terms B' or listing::text like '%Own terms A%'
  or listing::text like '%Private Way%' or exists(select from public.marketplace_customer_offers(0,current_setting('journey.load')::uuid))
 then raise exception 'Carrier did not receive an isolated view of its own offer'; end if;
end $$;

reset role;
do $$
begin
 if (select count(*) from dz_private.email_alerts where event='first_marketplace_offer')<>1 then
  raise exception 'First offer email duplicated';
 end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare load uuid:=current_setting('journey.load')::uuid; winner uuid; loser uuid;
begin
 if (select count(*) from public.marketplace_customer_offers(0,load) where actionable)<>2 then
  raise exception 'Owner did not see both bids';
 end if;
 select id into strict winner from public.marketplace_customer_offers(0,load) where amount_minor=20000;
 select id into strict loser from public.marketplace_customer_offers(0,load) where amount_minor=30000;
 perform public.v8_begin_checkout('quote',winner,'27100000-0000-0000-0000-000000000001');
 if public.v8_begin_checkout('quote',winner,'27100000-0000-0000-0000-000000000002')
  is distinct from '27100000-0000-0000-0000-000000000001'::uuid then raise exception 'Same quote did not resume'; end if;
 begin
  perform public.v8_begin_checkout('quote',loser,'27100000-0000-0000-0000-000000000003');
  raise exception 'Second quote reserved' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;

set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000007","aal":"aal1"}';
do $$
declare load uuid:=current_setting('journey.load')::uuid;
begin
 if exists(select from public.marketplace_active_listings() where load_id=load) then
  raise exception 'Listed during checkout reservation';
 end if;
 begin
  perform public.submit_marketplace_offer(load,21000,'EUR','VAT',current_date+2,'free','Monday','Late terms');
  raise exception 'A bid bypassed the checkout reservation' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;

set local role service_role;
select public.v8_payment_event('journey_fixture_paid','27100000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_fixture_journey","amount":20000,"currency":"eur","intent":"pi_fixture_journey","charge":"ch_fixture_journey"}');
select public.v8_payment_event('journey_fixture_paid','27100000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_fixture_journey","amount":20000,"currency":"eur","intent":"pi_fixture_journey","charge":"ch_fixture_journey"}');
set local role authenticated;
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.send_transport_message(id,'27200000-0000-0000-0000-000000000001','Fixture pickup confirmed') from public.transport_conversations;
select public.advance_transport(current_setting('journey.inquiry')::uuid,'picked_up');
select public.advance_transport(current_setting('journey.inquiry')::uuid,'in_transit');
select public.advance_transport(current_setting('journey.inquiry')::uuid,'delivered');

set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.transport_messages)<>1
  or public.transport_request_page(current_setting('journey.receipt'))->>'agreed_schedule' is distinct from 'Monday'
 then raise exception 'Journey workspace is missing private chat or agreed date'; end if;
end $$;
select public.v8_payment_action('27100000-0000-0000-0000-000000000001','confirm');
set local request.jwt.claims='{"sub":"27000000-0000-0000-0000-000000000002","aal":"aal2"}';
do $$
begin
 if public.transport_request_page(current_setting('journey.receipt'))->>'state'<>'completed'
  or (public.manager_inquiry_metrics(30)->>'accepted_share')::numeric<>1 then
  raise exception 'Delivery or management metrics incorrect';
 end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from dz_private.payment_operations where kind='transfer')<>1 then
  raise exception 'Transfer was not queued once';
 end if;
end $$;
rollback;
