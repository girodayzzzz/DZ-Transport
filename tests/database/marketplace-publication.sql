begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('26000000-0000-0000-0000-000000000001','customer@example.invalid',now()),
 ('26000000-0000-0000-0000-000000000002','manager@example.invalid',now()),
 ('26000000-0000-0000-0000-000000000003','free-a@example.invalid',now()),
 ('26000000-0000-0000-0000-000000000004','free-b@example.invalid',now()),
 ('26000000-0000-0000-0000-000000000005','pending@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('26000000-0000-0000-0000-000000000002','admin',true),
 ('26000000-0000-0000-0000-000000000003','partner',true),
 ('26000000-0000-0000-0000-000000000004','partner',true),
 ('26000000-0000-0000-0000-000000000005','partner',false);
update auth.users set phone='+38640123456' where id in (select user_id from public.user_roles where role='partner' and approved);
insert into public.companies(owner_id,name,coverage,services)
select id,email,'AT','Transport' from auth.users where right(id::text,1) in ('3','4');
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,created_at) values
 ('26100000-0000-0000-0000-000000000001',null,'customer@example.invalid','Secret Lane 42','Hidden Road 17','car',now()-interval '2 days'),
 ('26100000-0000-0000-0000-000000000002','26000000-0000-0000-0000-000000000001','customer@example.invalid','Private A','Private B','cargo',now());
insert into dz_private.guest_receipts(client_reference,inquiry_id,network_key,payload)
 values('DZT-20261212-PUBL01','26100000-0000-0000-0000-000000000001',repeat('a',64),'{"contact":{"email":"customer@example.invalid"}}');

set local role authenticated;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if exists(select from public.portal_admin_marketplace_work()) then raise exception 'Manager queue bypassed MFA'; end if;
 begin
  perform public.approve_publish_marketplace_request('26100000-0000-0000-0000-000000000001','vehicle','SI','RO',false,null,null,'{"summary":"Car"}');
  raise exception 'Publication bypassed MFA' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000002","aal":"aal2"}';
do $$
declare i uuid:='26100000-0000-0000-0000-000000000001'; published uuid; registered uuid;
begin
 if not exists(select from public.portal_admin_marketplace_work('awaitingPublication','DZT-20261212-PUBL01')
  where id=i and submitted_at=now()-interval '2 days') then raise exception 'Missing real submission time'; end if;
 begin
  perform public.approve_publish_marketplace_request(i,'vehicle','SI','RO',false,null,null,'{"summary":"Secret Lane 42"}');
  raise exception 'Private address published' using errcode='XX000';
 exception when raise_exception then null;
 end;
 if (select status from public.transport_inquiries where id=i)<>'new_inquiry' then
  raise exception 'Failed publication changed status';
 end if;
 begin
  perform public.approve_publish_marketplace_request(i,'vehicle','SI','RO',false,null,null,
   '{"summary":"One vehicle","cargo_specs":{"pickup_access":"Secret Lane 42"}}');
  raise exception 'Unreviewed cargo text published' using errcode='XX000';
 exception when raise_exception then null;
 end;
 perform public.request_inquiry_revision(i,array['cargo'],'Confirm cargo pieces first.');
 begin
  perform public.approve_publish_marketplace_request(i,'vehicle','SI','RO',false,null,null,'{"summary":"One vehicle"}');
  raise exception 'Publication bypassed a pending customer update' using errcode='XX000';
 exception when object_not_in_prerequisite_state then null;
 end;
 perform public.decide_inquiry_revision((public.transport_inquiry_revision(i)->'latest'->>'id')::uuid,false,'Confirmed independently.');
 published:=public.approve_publish_marketplace_request(i,'vehicle','SI','RO',false,null,null,
  jsonb_build_object('summary','One vehicle','pickup_city','Murska Sobota','delivery_city','Oradea','pickup_date',current_date+2,
   'weight_kg',1400,'cargo_specs','{"piece_count":"1","pickup_equipment":"yes","delivery_access":"appointment"}'::jsonb));
 if public.marketplace_load_detail(published)->'cargo_specs'->>'piece_count' is distinct from '1' then
  raise exception 'Reviewed cargo fields are missing';
 end if;
 if public.approve_publish_marketplace_request(i,'vehicle','SI','RO',false,null,null,'{"summary":"Do not overwrite"}') is distinct from published
  or public.marketplace_load_detail(published)->>'description'<>'One vehicle' then raise exception 'Publication retry changed result'; end if;
 if not exists(select from public.portal_admin_marketplace_work('publishedWithoutOffers') where id=i)
  or exists(select from public.portal_admin_marketplace_work('awaitingPublication') where id=i)
 then raise exception 'Incorrect publication queues'; end if;
 perform set_config('dz.test.guest_load',published::text,true);
 registered:=public.approve_publish_marketplace_request('26100000-0000-0000-0000-000000000002','cargo','SI','DE',false,null,null,'{"summary":"One crate"}');
 perform set_config('dz.test.registered_load',registered::text,true);
end $$;

reset role;
-- Both fixture publications happened in one transaction. Give them distinct timestamps.
update dz_private.published_loads set published_at=now()+interval '1 second'
 where inquiry_id='26100000-0000-0000-0000-000000000002';
do $$
begin
 if (select count(*) from public.transport_status_history where status='awaiting_carrier_offer')<>2
  or (select count(*) from public.notifications where event='status_changed')<>1
 then raise exception 'Approval emitted duplicate status history or notices'; end if;
end $$;

set local role anon;
set local request.jwt.claims='{}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if public.marketplace_load_detail(load)::text ~ 'Secret Lane|Hidden Road|example.invalid'
  or public.transport_request_page('DZT-20261212-PUBL01') is not null
  or has_function_privilege('anon','public.marketplace_active_listings(integer)','execute')
 then raise exception 'Anonymous access exceeds the public projection'; end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000005","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if exists(select from public.marketplace_active_listings()) or (public.marketplace_load_detail(load)->>'can_bid')::boolean then
  raise exception 'Unapproved carrier has marketplace rights';
 end if;
 begin
  perform public.submit_marketplace_offer(load,24000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
  raise exception 'Unapproved carrier bid succeeded' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if (select count(*) from public.marketplace_active_listings())<>2
  or (select load_id from public.marketplace_active_listings() limit 1)::text<>current_setting('dz.test.registered_load')
  or not exists(select from public.marketplace_loads() where load_id=load)
  or public.marketplace_request_access(load) is not null
  or not (public.marketplace_load_detail(load)->>'can_bid')::boolean
 then raise exception 'Free carrier listing or access incorrect'; end if;
 perform public.ask_load_question(load,true,'Is the vehicle drivable?');
 perform public.submit_marketplace_offer(load,24000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
 perform public.submit_marketplace_offer(load,24000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
 perform public.submit_marketplace_offer(current_setting('dz.test.registered_load')::uuid,30000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if exists(select from public.marketplace_listing_questions(load)) then raise exception 'Unmoderated question leaked'; end if;
 perform public.submit_marketplace_offer(load,25000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
end $$;

reset role;
set local role service_role;
do $$
begin
 if public.issue_guest_inquiry_claim('DZT-20261212-PUBL01','customer@example.invalid',repeat('1',64)) is null
  or public.redeem_guest_inquiry_claim(repeat('1',64),'26000000-0000-0000-0000-000000000001')
   is distinct from '26100000-0000-0000-0000-000000000001'::uuid
 then raise exception 'Guest inquiry with bids could not be claimed'; end if;
 if public.redeem_guest_inquiry_claim(repeat('1',64),'26000000-0000-0000-0000-000000000001') is not null then
  raise exception 'Claim token could be replayed';
 end if;
end $$;

reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if (select count(*) from public.marketplace_customer_offers(0,load) where actionable)<>2 then
  raise exception 'Claimant cannot compare existing bids';
 end if;
 if (select count(distinct item->>'quote_id')
     from jsonb_array_elements(public.portal_notification_feed()->'items') item
     where item->>'event'='portal_offer' and item->>'load_id'=load::text and item->>'pickup'='Murska Sobota')<>2
 then raise exception 'Guest claim did not create exactly two targeted offer notices'; end if;
 perform set_config('dz.test.offer_notice',(select id::text from public.notifications
  where event='portal_offer' and inquiry_id='26100000-0000-0000-0000-000000000001' limit 1),true);
 perform public.answer_load_question((select id from public.marketplace_listing_questions(load)),'Yes, it is drivable.');
 perform public.answer_load_question((select id from public.marketplace_listing_questions(load)),'Yes, it is drivable.');
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if (select answer from public.marketplace_listing_questions(load)) is distinct from 'Yes, it is drivable.'
  or (select count(*) from public.notifications where event='marketplace_answer' and target_state=load::text)<>1
 then raise exception 'Answer or actionable notification is missing or duplicated'; end if;
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000001","aal":"aal1"}';
select public.decide_marketplace_offer(id,true) from public.marketplace_customer_offers(0,current_setting('dz.test.guest_load')::uuid)
 where amount_minor=24000;
select public.cancel_marketplace_request(current_setting('dz.test.registered_load')::uuid);

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if exists(select from public.marketplace_active_listings())
  or public.marketplace_load_detail(load)#>>'{my_bid,amount_minor}' is distinct from '25000'
  or public.marketplace_load_detail(load)#>>'{my_bid,status}' is distinct from 'rejected'
  or public.marketplace_load_detail(load)->>'description' is not null
  or public.marketplace_request_access(load) is not null
  or exists(select from public.marketplace_customer_offers(0,load))
  or public.marketplace_load_detail(current_setting('dz.test.registered_load')::uuid) is not null then
  raise exception 'Closed listing history was missing or leaked private data';
 end if;
 if (select count(*) from jsonb_array_elements(public.portal_notification_feed()->'items') item
      where item->>'event'='marketplace_bid_closed' and item->>'target_state'='other_bid_accepted')<>1
 then raise exception 'Competing carrier did not get one targeted closure notice'; end if;
 perform public.mark_notification_read(current_setting('dz.test.offer_notice')::uuid);
 begin
  perform public.submit_marketplace_offer(load,26000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
  raise exception 'A stale offer form submitted after acceptance' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.guest_load')::uuid;
begin
 if public.marketplace_request_access(load)->>'pickup_address' is distinct from 'Secret Lane 42'
  or not exists(select from public.transport_conversations) then raise exception 'Confirmed carrier lost order history'; end if;
 if (select count(*) from jsonb_array_elements(public.portal_notification_feed()->'items') item
      where item->>'event'='marketplace_bid_accepted' and nullif(item->>'reference','') is not null)<>1
 then raise exception 'Chosen carrier did not receive exactly one linked acceptance'; end if;
 if (select count(*) from jsonb_array_elements(public.portal_notification_feed()->'items') item
      where item->>'event'='marketplace_bid_closed' and item->>'load_id'=current_setting('dz.test.registered_load'))<>1
  or public.marketplace_load_detail(current_setting('dz.test.registered_load')::uuid)->>'state'<>'cancelled'
 then raise exception 'Cancellation did not provide an authorized history and notice'; end if;
end $$;

set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if exists(select from public.notifications where id=current_setting('dz.test.offer_notice')::uuid and read_at is not null)
 then raise exception 'A competing carrier changed the buyer notice'; end if;
 perform public.mark_notification_read(current_setting('dz.test.offer_notice')::uuid);
 if not exists(select from public.notifications where id=current_setting('dz.test.offer_notice')::uuid and read_at is not null)
 then raise exception 'Owner could not mark one notice'; end if;
 if (select count(*) from public.notifications where event='portal_offer' and quote_id is not null
  and inquiry_id='26100000-0000-0000-0000-000000000001')<>2
 then raise exception 'Acceptance triggered a duplicate new offer'; end if;
 perform public.mark_portal_notifications_read();
 if public.portal_notification_feed()->>'unread' is distinct from '0'
  or jsonb_array_length(public.portal_notification_feed()->'items')<2
 then raise exception 'Mark all did not preserve history'; end if;
end $$;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000003","aal":"aal1"}';

-- Retain legacy records while rejecting newly elapsed pickup dates on the active list and write path.
reset role;
update public.transport_inquiries set status='awaiting_carrier_offer' where id='26100000-0000-0000-0000-000000000002';
update dz_private.published_loads set published=true where inquiry_id='26100000-0000-0000-0000-000000000002';
update dz_private.marketplace_load_details set pickup_date=current_date-2 where inquiry_id='26100000-0000-0000-0000-000000000002';
set local role authenticated;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
declare load uuid:=current_setting('dz.test.registered_load')::uuid;
begin
 if exists(select from public.marketplace_active_listings()) or public.marketplace_load_detail(load) is not null then
  raise exception 'Expired listing remains active';
 end if;
 begin
  perform public.submit_marketplace_offer(load,25000,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
  raise exception 'Expired listing accepted another offer' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;
do $$ begin
 if exists(select from public.portal_admin_marketplace_work('expiredPickup')) then
  raise exception 'Carrier received the Manager expired pickup queue';
 end if;
end $$;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$ begin
 if exists(select from public.portal_admin_marketplace_work('expiredPickup')) then
  raise exception 'Expired pickup queue bypassed MFA';
 end if;
end $$;
set local request.jwt.claims='{"sub":"26000000-0000-0000-0000-000000000002","aal":"aal2"}';
do $$ begin
 if not exists(select from public.portal_admin_marketplace_work('expiredPickup')
  where id='26100000-0000-0000-0000-000000000002')
 or exists(select from public.portal_admin_marketplace_work('publishedWithoutOffers')
  where id='26100000-0000-0000-0000-000000000002') then
  raise exception 'Expired pickup is missing from the Manager review queue';
 end if;
 if public.manager_route_nudge('26100000-0000-0000-0000-000000000002',true)<>0 then
  raise exception 'Expired pickup sent a carrier notification';
 end if;
end $$;
-- One request can receive bids from more carriers than fit on one result page.
reset role;
insert into auth.users(id,email,email_confirmed_at,phone)
 select md5('marketplace-carrier-'||n)::uuid,'carrier-'||n||'@example.invalid',now(),'+38640123456'
 from generate_series(1,101) n;
insert into public.user_roles(user_id,role,approved)
 select md5('marketplace-carrier-'||n)::uuid,'partner',true from generate_series(1,101) n;
insert into public.companies(owner_id,name,coverage,services)
 select md5('marketplace-carrier-'||n)::uuid,'Carrier '||n,'SI','Transport' from generate_series(1,101) n;
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,status)
 values('26100000-0000-0000-0000-000000000003','26000000-0000-0000-0000-000000000001',
 'customer@example.invalid','SI','DE','cargo','awaiting_carrier_offer');
insert into dz_private.published_loads(inquiry_id,public_id,category,origin_country,destination_country,published)
 values('26100000-0000-0000-0000-000000000003','26200000-0000-0000-0000-000000000003','cargo','SI','DE',true);

set local role authenticated;
do $$
declare n integer; load constant uuid:='26200000-0000-0000-0000-000000000003'; chosen uuid;
begin
 for n in 1..101 loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',md5('marketplace-carrier-'||n)::uuid,'aal','aal1')::text,true);
  perform public.submit_marketplace_offer(load,20000+n,'EUR','VAT',current_date+2,'free','Tomorrow','Terms');
 end loop;
 perform set_config('request.jwt.claims','{"sub":"26000000-0000-0000-0000-000000000001","aal":"aal1"}',true);
 if (select count(*) from public.marketplace_customer_offers(0,load) where actionable)<>100
  or (select count(*) from public.marketplace_customer_offers(100,load) where actionable)<>1 then
  raise exception 'Offer count was capped or pagination lost a valid offer';
 end if;
 select id into strict chosen from public.marketplace_customer_offers(100,load);
 perform public.decide_marketplace_offer(chosen,true);
 if not exists(select from public.marketplace_customer_offers(100,load) where id=chosen and status='accepted') then
  raise exception 'Customer could not choose an offer from the second page';
 end if;
end $$;
rollback;
