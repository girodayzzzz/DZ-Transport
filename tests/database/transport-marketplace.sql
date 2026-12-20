begin;
insert into auth.users values
 ('14000000-0000-0000-0000-000000000001','owner@example.invalid',now()),
 ('14000000-0000-0000-0000-000000000002','first@example.invalid',now()),
 ('14000000-0000-0000-0000-000000000003','second@example.invalid',now()),
 ('14000000-0000-0000-0000-000000000004','other@example.invalid',now());
insert into public.user_roles(user_id,role,approved)
select id,'partner',true from auth.users where right(id::text,1) in ('2','3');
update auth.users set phone='+38640123456' where id in (select user_id from public.user_roles where role='partner' and approved);
insert into public.companies(owner_id,name,coverage,services)
select id,email,'SI','Transport' from auth.users where right(id::text,1) in ('2','3');
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,status)
values
 ('14100000-0000-0000-0000-000000000001','14000000-0000-0000-0000-000000000001','owner@example.invalid','Private pickup','Private delivery','Private description','awaiting_carrier_offer'),
 ('14100000-0000-0000-0000-000000000002','14000000-0000-0000-0000-000000000001','owner@example.invalid','Private pickup','Private delivery','Private description','awaiting_carrier_offer');
insert into dz_private.published_loads(inquiry_id,public_id,category,origin_country,destination_country,published)
values
 ('14100000-0000-0000-0000-000000000001','14200000-0000-0000-0000-000000000001','cargo','SI','DE',true),
 ('14100000-0000-0000-0000-000000000002','14200000-0000-0000-0000-000000000002','cargo','SI','DE',false);

set local role authenticated;
set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000001","aal":"aal1"}';
select public.save_marketplace_profile('Public Customer',true);
do $$
declare profile_id uuid;
begin
 profile_id:= (public.my_marketplace_profile()->>'id')::uuid;
 if public.marketplace_public_profile(profile_id)->>'name' is distinct from 'Public Customer'
  or public.marketplace_public_profile(profile_id) ?| array['email','user_id','address']
 then raise exception 'Incorrect public profile projection'; end if;
 perform public.save_marketplace_profile(null,false);
 if public.marketplace_public_profile(profile_id) is not null
 then raise exception 'Hidden profile remains public'; end if;
 if has_function_privilege('anon','public.marketplace_insurance_document(uuid)','execute')
 then raise exception 'Anonymous document access'; end if;
end $$;

set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
begin
 if exists(select 1 from public.marketplace_loads()) then raise exception 'Unapproved carrier sees listings'; end if;
 if exists(select 1 from public.marketplace_customer_offers()) then raise exception 'Unrelated customer sees offers'; end if;
 begin
  perform public.submit_marketplace_offer('14200000-0000-0000-0000-000000000001',20000,'EUR','VAT included',current_date+2,'free','Monday','Terms');
  raise exception 'Unapproved carrier submitted a bid' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.marketplace_loads())<>1
  or exists(select 1 from public.transport_inquiries where id='14100000-0000-0000-0000-000000000001')
 then raise exception 'Marketplace publication exposes private or unpublished records'; end if;
 begin
  perform public.submit_marketplace_offer('14200000-0000-0000-0000-000000000002',20000,'EUR','VAT included',current_date+2,'free','Monday','Terms');
  raise exception 'Bid accepted for unpublished load' using errcode='XX000';
 exception when raise_exception then null;
 end;
end $$;
select public.submit_marketplace_offer('14200000-0000-0000-0000-000000000001',20000,'EUR','VAT included',current_date+2,'free','Monday','Terms',
 'carrier_liability',encode(convert_to('%PDF-fixture','UTF8'),'base64'));

set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000003","aal":"aal1"}';
select public.submit_marketplace_offer('14200000-0000-0000-0000-000000000001',22000,'EUR','VAT included',current_date+2,'free','Tuesday','Terms');
do $$
begin
 if (select count(*) from public.transport_quotes)<>1
  or exists(select 1 from public.transport_conversations)
 then raise exception 'Carrier sees another carrier bid or premature chat'; end if;
end $$;

set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
declare winner uuid; loser uuid; chat uuid;
begin
 if (select count(*) from public.marketplace_customer_offers() where actionable)<>2
 then raise exception 'Customer cannot compare both bids'; end if;
 select id into strict winner from public.marketplace_customer_offers() where amount_minor=20000;
 select id into strict loser from public.marketplace_customer_offers() where amount_minor=22000;
 if public.marketplace_insurance_document(winner) is distinct from encode(convert_to('%PDF-fixture','UTF8'),'base64')
 then raise exception 'Owner cannot read attached evidence'; end if;
 perform public.decide_marketplace_offer(loser,false);
 if not exists(select 1 from public.marketplace_customer_offers() where id=loser and status='rejected' and not actionable)
 then raise exception 'Rejection was not recorded'; end if;
 perform public.decide_marketplace_offer(winner,true);
 perform public.decide_marketplace_offer(winner,true);
 select id into strict chat from public.transport_conversations;
 perform public.send_transport_message(chat,'14300000-0000-0000-0000-000000000001','Private fixture');
 if (select status from public.transport_inquiries where id='14100000-0000-0000-0000-000000000001')<>'carrier_assigned'
 then raise exception 'Acceptance did not assign the selected carrier'; end if;
end $$;

reset role;
select set_config('dz.test.winner',(select bid_id::text from dz_private.booking_agreements limit 1),true);
set local role authenticated;
set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if public.marketplace_insurance_document(current_setting('dz.test.winner')::uuid) is not null then
  raise exception 'Other carrier can read the insurance evidence';
 end if;
 if exists(select 1 from public.transport_conversations) or exists(select 1 from public.transport_messages)
  or exists(select 1 from public.marketplace_loads())
 then raise exception 'Rejected carrier can read chat or re-open the listing'; end if;
end $$;
set local request.jwt.claims='{"sub":"14000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.transport_messages where body='Private fixture')<>1
 then raise exception 'Selected carrier cannot read chat'; end if;
end $$;
rollback;
