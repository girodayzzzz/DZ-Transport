begin;
insert into auth.users(id,email,email_confirmed_at,phone) values
 ('31000000-0000-0000-0000-000000000001','revision-owner@example.invalid',now(),null),
 ('31000000-0000-0000-0000-000000000002','revision-manager@example.invalid',now(),null),
 ('31000000-0000-0000-0000-000000000003','revision-carrier@example.invalid',now(),null),
 ('31000000-0000-0000-0000-000000000004','revision-other@example.invalid',now(),null);
insert into public.user_roles(user_id,role,approved) values
 ('31000000-0000-0000-0000-000000000002','admin',true),
 ('31000000-0000-0000-0000-000000000003','partner',true),
 ('31000000-0000-0000-0000-000000000004','partner',true);
insert into public.companies(owner_id,name,coverage,services) values
 ('31000000-0000-0000-0000-000000000003','Fixture carrier','SI','Pallets'),
 ('31000000-0000-0000-0000-000000000004','Other carrier','DE','Pallets');
insert into public.partner_applications(applicant_id,state)
 values('31000000-0000-0000-0000-000000000003','approved');
select set_config('revision.original','{"transportCategory":"pallet","language":"sl","contact":{"email":"revision-owner@example.invalid"},
 "pickup":{"pickupCity":"Ljubljana","pickupPostal":"1000","pickupCountry":"SI","pickupAddress":"Private Lane 42"},
 "delivery":{"deliveryCity":"Berlin","deliveryPostal":"10115","deliveryCountry":"DE"},
 "cargo":{"description":"Machine parts","items":[{"quantity":1,"unitWeightKg":300}]},"schedule":{}}',true);
select set_config('revision.proposal',jsonb_set(jsonb_set(current_setting('revision.original')::jsonb,
 '{cargo,items,0,unitWeightKg}','350'),'{pickup,pickupCity}','"Maribor"')::text,true);
set local role service_role;
select set_config('revision.reference',public.ingest_account_inquiry('DZT-20261220-REV031',repeat('3',64),
 'revision-owner@example.invalid','Ljubljana · 1000 · SI','Berlin · 10115 · DE','pallet',
 current_setting('revision.original')::jsonb,'31000000-0000-0000-0000-000000000001')::text,true);
reset role;
select set_config('revision.inquiry',(select id::text from public.transport_inquiries where reference=current_setting('revision.reference')::uuid),true);
set local role authenticated;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 begin
  perform public.request_inquiry_revision(current_setting('revision.inquiry')::uuid,array['cargo'],'Confirm packaged weight');
  raise exception 'Revision request bypassed MFA';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000002","aal":"aal2"}';
select set_config('revision.listing',public.approve_publish_marketplace_request(current_setting('revision.inquiry')::uuid,
 'pallet','SI','DE',false,null,null,'{"summary":"Machine parts"}')::text,true);
select set_config('revision.id',public.request_inquiry_revision(current_setting('revision.inquiry')::uuid,
 array['cargo'],'Confirm packaged weight')::text,true);
do $$
begin
 if not exists(select from public.manager_carrier_offer_profiles(array['31000000-0000-0000-0000-000000000003'::uuid])
  where not profile_complete) then raise exception 'Manager did not see incomplete approved profile'; end if;
 if public.request_inquiry_revision(current_setting('revision.inquiry')::uuid,array['cargo'],'Confirm packaged weight')::text
  <>current_setting('revision.id') then raise exception 'Manager retry duplicated request'; end if;
end $$;

set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if public.carrier_offer_profile_ready() then raise exception 'Missing phone incorrectly accepted'; end if;
 if public.transport_inquiry_revision(current_setting('revision.inquiry')::uuid) is not null then
  raise exception 'Carrier saw private edit';
 end if;
 begin
  perform public.submit_marketplace_offer(current_setting('revision.listing')::uuid,20000,'EUR','VAT',current_date+2,'free','Monday','Standard');
  raise exception 'Incomplete carrier submitted a bid';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update auth.users set phone='+38640123456' where id in ('31000000-0000-0000-0000-000000000003','31000000-0000-0000-0000-000000000004');
set local role authenticated;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('revision.listing')::uuid,20000,'EUR','VAT',current_date+2,'free','Monday','Standard');
select set_config('revision.bid',(select id::text from public.transport_quotes where amount_minor=20000),true);
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000004","aal":"aal1"}';
select public.submit_marketplace_offer(current_setting('revision.listing')::uuid,25000,'EUR','VAT',current_date+2,'free','Monday','Second carrier');

set local role service_role;
do $$
declare inquiry uuid:=current_setting('revision.inquiry')::uuid; proposal jsonb:=current_setting('revision.proposal')::jsonb;
begin
 begin
  perform public.submit_inquiry_revision(inquiry,'31000000-0000-0000-0000-000000000004',proposal,null);
  raise exception 'A different account proposed changes';
 exception when insufficient_privilege then null; end;
 for retry in 1..2 loop
  if public.submit_inquiry_revision(inquiry,'31000000-0000-0000-0000-000000000001',proposal,null)::text
   <>current_setting('revision.reference') then raise exception 'Revision changed the stable reference'; end if;
 end loop;
end $$;
set local role authenticated;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if public.transport_inquiry_revision(current_setting('revision.inquiry')::uuid)#>>'{latest,state}'<>'submitted' then
  raise exception 'Owner did not see submitted correction';
 end if;
 begin
  perform public.decide_marketplace_offer(current_setting('revision.bid')::uuid,true);
  raise exception 'Old bid accepted during review' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000002","aal":"aal2"}';
select public.decide_inquiry_revision(current_setting('revision.id')::uuid,true);
select public.decide_inquiry_revision(current_setting('revision.id')::uuid,true);
do $$
begin
 if (select count(*) from public.transport_quotes where inquiry_id=current_setting('revision.inquiry')::uuid and status='withdrawn')<>2 then
  raise exception 'Old bids remained actionable';
 end if;
 if public.approve_publish_marketplace_request(current_setting('revision.inquiry')::uuid,
  'pallet','SI','DE',false,null,null,'{"summary":"Machine parts, revised weight","weight_kg":350}')::text
  <>current_setting('revision.listing') then raise exception 'Publication changed the existing link'; end if;
end $$;

set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
declare load uuid:=current_setting('revision.listing')::uuid; revision uuid:=current_setting('revision.id')::uuid;
begin
 if public.marketplace_revision_can_reoffer(load) is distinct from revision then raise exception 'Original bidder cannot renew'; end if;
 if not exists(select from jsonb_array_elements(public.portal_notification_feed()->'items') where value->>'event'='inquiry_revision_reopened')
 then raise exception 'Original bidder did not get a republish notice'; end if;
 perform public.renew_marketplace_offer(load,revision,21500,'EUR','VAT',current_date+2,'free','Tuesday','New terms');
 perform public.renew_marketplace_offer(load,revision,21500,'EUR','VAT',current_date+2,'free','Tuesday','New terms');
 if public.marketplace_revision_can_reoffer(load) is not null then raise exception 'Renewal can be retried as a second offer'; end if;
 if public.marketplace_load_detail(load)::text like '%Private Lane%' then raise exception 'Private route in public listing'; end if;
end $$;
reset role;
do $$
begin
 if (select count(*) from dz_private.inquiry_revision_bids where revision_id=current_setting('revision.id')::uuid)<>2
 or (select count(*) from public.notifications where inquiry_id=current_setting('revision.inquiry')::uuid and event='inquiry_revision_offer')<>1
 then raise exception 'Missing offer history or duplicate notification'; end if;
end $$;
set local role service_role;
do $$
begin
 begin
  perform public.submit_inquiry_revision(current_setting('revision.inquiry')::uuid,'31000000-0000-0000-0000-000000000001',
   current_setting('revision.original')::jsonb,null);
  raise exception 'An older editor overwrote approved changes';
 exception when object_not_in_prerequisite_state then null; end;
 if public.ingest_account_inquiry('DZT-20261220-REV031',repeat('3',64),'revision-owner@example.invalid',
  'Ljubljana · 1000 · SI','Berlin · 10115 · DE','pallet',current_setting('revision.original')::jsonb,
  '31000000-0000-0000-0000-000000000001')::text<>current_setting('revision.reference')
 then raise exception 'An exact retry of original intake stopped working'; end if;
end $$;
select public.submit_inquiry_revision(current_setting('revision.inquiry')::uuid,'31000000-0000-0000-0000-000000000001',
 current_setting('revision.original')::jsonb,current_setting('revision.id')::uuid);
set local role authenticated;
set local request.jwt.claims='{"sub":"31000000-0000-0000-0000-000000000001","aal":"aal1"}';
select public.cancel_marketplace_request(current_setting('revision.listing')::uuid);
do $$
begin
 if public.transport_inquiry_revision(current_setting('revision.inquiry')::uuid)#>>'{latest,state}'<>'cancelled' then
  raise exception 'Cancelling the inquiry left a revision open';
 end if;
end $$;
rollback;
