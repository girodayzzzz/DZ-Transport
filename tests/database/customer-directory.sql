begin;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('29000000-0000-0000-0000-000000000001','business@example.invalid',now(),'{"dz_signup_intent":"customer"}'),
 ('29000000-0000-0000-0000-000000000002','customer-no-orders@example.invalid',null,'{}'),
 ('29000000-0000-0000-0000-000000000003','manager@example.invalid',now(),'{}'),
 ('29000000-0000-0000-0000-000000000004','carrier@example.invalid',now(),'{"dz_signup_intent":"carrier"}'),
 ('29000000-0000-0000-0000-000000000005','operator@example.invalid',now(),'{}');
insert into public.user_roles(user_id,role,approved) values
 ('29000000-0000-0000-0000-000000000003','admin',true),
 ('29000000-0000-0000-0000-000000000004','partner',true),
 ('29000000-0000-0000-0000-000000000005','operator',true);
insert into public.transport_inquiries(customer_id,contact_email,origin,destination,description) values
 ('29000000-0000-0000-0000-000000000001','dispatch@example.invalid','Ljubljana','Berlin','pallet'),
 (null,'customer-no-orders@example.invalid','Koper','Ptuj','cargo');

set local role authenticated;
set local request.jwt.claims='{"sub":"29000000-0000-0000-0000-000000000001","aal":"aal1"}';
select public.choose_customer_account_type('business_customer');
select public.complete_free_customer_onboarding('Business contact','Old business name');
select public.save_customer_contact('Business contact','+386 40 123 456','Fixture Logistics');
do $$
begin
 if not exists(select 1 from public.profiles where contact_phone='+38640123456' and business_name='Fixture Logistics') then
  raise exception 'Profile contact not saved';
 end if;
 if not exists(select 1 from public.transport_inquiries where contact_email='dispatch@example.invalid') then
  raise exception 'Saving a profile changed the shipment contact';
 end if;
end $$;

do $$
declare actor record;
begin
 for actor in select * from (values
  ('29000000-0000-0000-0000-000000000001','aal2'),
  ('29000000-0000-0000-0000-000000000003','aal1'),
  ('29000000-0000-0000-0000-000000000004','aal2'),
  ('29000000-0000-0000-0000-000000000005','aal2')
 ) as sample(id,aal) loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor.id,'aal',actor.aal)::text,true);
  begin
   perform public.manager_customer_directory();
   raise exception 'Directory allowed actor % / %',actor.id,actor.aal;
  exception when insufficient_privilege then null;
  end;
 end loop;
end $$;

set local request.jwt.claims='{"sub":"29000000-0000-0000-0000-000000000003","aal":"aal2"}';
do $$
begin
 if (select count(*) from public.manager_customer_directory())<>2 then
  raise exception 'Directory is missing a customer or includes staff';
 end if;
 if not exists(select 1 from public.manager_customer_directory('FIXTURE','confirmed','active')
  where contact_phone='+38640123456' and email='business@example.invalid' and registered_at is not null) then
  raise exception 'Search or active filter did not return the business customer';
 end if;
 if not exists(select 1 from public.manager_customer_directory('customer-no-orders','unconfirmed','no_inquiries')
  where contact_phone is null and not has_inquiries) then
  raise exception 'Guest contact was attached to an account or no-order customer was omitted';
 end if;
 if (select count(*) from public.manager_customer_directory('', 'all','all',1,1))<>1
  or exists(select from public.manager_customer_directory('', 'all','all',2,1)) then
  raise exception 'Pagination returned an invalid page';
 end if;
 if has_function_privilege('anon','public.manager_customer_directory(text,text,text,integer,integer)','execute') then
  raise exception 'Anonymous directory access';
 end if;
end $$;
rollback;
