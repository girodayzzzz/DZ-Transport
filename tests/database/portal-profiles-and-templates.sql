begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('34000000-0000-0000-0000-000000000001','customer34@example.invalid',now()),
 ('34000000-0000-0000-0000-000000000002','carrier34@example.invalid',now()),
 ('34000000-0000-0000-0000-000000000003','manager34@example.invalid',now()),
 ('34000000-0000-0000-0000-000000000004','unconfirmed34@example.invalid',null);
insert into public.user_roles(user_id,role,approved) values
 ('34000000-0000-0000-0000-000000000002','partner',true),
 ('34000000-0000-0000-0000-000000000003','admin',true);
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,status)
 values('34000000-0000-0000-0000-000000000005','34000000-0000-0000-0000-000000000001',
 'customer34@example.invalid','Ljubljana','Maribor','Pallets','completed');
insert into dz_private.guest_receipts(client_reference,inquiry_id,network_key,payload) values(
 'DZT-20261222-TEST34','34000000-0000-0000-0000-000000000005',repeat('3',64),
 '{"transportCategory":"pallet","pickup":{"pickupCountry":"SI","pickupCity":"Ljubljana","pickupAddress":"Private Lane 42"},
 "delivery":{"deliveryCountry":"SI","deliveryCity":"Maribor"},"cargo":{"description":"Parts"},
 "schedule":{"pickupDate":"2026-12-24"},"contact":{"email":"customer34@example.invalid"},"reference":"original"}'
);

set local role authenticated;
set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000001","aal":"aal1"}';
insert into public.saved_transport_locations(id,label,country,city,postal,address,site_type)
 values('34000000-0000-0000-0000-000000000006','Warehouse','SI','Ljubljana','1000','Private Lane 42','commercial');
do $$
declare template jsonb;
begin
 update public.saved_transport_locations set label='Main warehouse' where id='34000000-0000-0000-0000-000000000006';
 if not found then raise exception 'Owner cannot edit address'; end if;
 template:=public.repeat_transport_inquiry('34000000-0000-0000-0000-000000000005');
 if template->'cargo'->>'description' is distinct from 'Parts' or template->'pickup'->>'pickupAddress' is distinct from 'Private Lane 42'
    or template ?| array['contact','schedule','reference'] then
  raise exception 'Wrong repeat template %',template;
 end if;
 begin
  perform public.save_carrier_showcase('Pallets','SI','Box truck','{}');
  raise exception 'Unapproved account could publish fleet';
 exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000003","aal":"aal2"}';
do $$
begin
 if exists(select from public.saved_transport_locations) or public.repeat_transport_inquiry('34000000-0000-0000-0000-000000000005') is not null then
  raise exception 'Manager acquired private templates';
 end if;
 delete from public.saved_transport_locations where id='34000000-0000-0000-0000-000000000006';
 if found then raise exception 'Manager deleted a private address'; end if;
end $$;

set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000004","aal":"aal1"}';
do $$
begin
 begin
  insert into public.saved_transport_locations(label,country,city,postal,site_type)
  values('Hidden','SI','Ljubljana','1000','commercial');
  raise exception 'Unverified user saved an address';
 exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if exists(select from public.saved_transport_locations) or public.repeat_transport_inquiry('34000000-0000-0000-0000-000000000005') is not null then
  raise exception 'Carrier acquired another user private templates';
 end if;
 begin
  perform public.save_carrier_showcase('Pallets','SI','Box truck',array['data:image/svg+xml,<svg/>']);
  raise exception 'Invalid photo accepted';
 exception when invalid_parameter_value then null; end;
end $$;
select public.save_carrier_showcase('Pallets','SI','Box truck',array['/9j/AAAA']);
select public.save_marketplace_profile('Carrier Test',true);
select set_config('dz.test_showcase',public.my_marketplace_profile()->>'id',true);
do $$
begin
 if public.my_carrier_showcase()->>'fleet' is distinct from 'Box truck' then raise exception 'Carrier cannot read own fleet'; end if;
end $$;

set local role anon;
set local request.jwt.claims='{}';
do $$
declare featured jsonb:=public.carrier_public_showcase(current_setting('dz.test_showcase')::uuid);
begin
 if featured->>'fleet' is distinct from 'Box truck' or featured ? 'owner_id' then raise exception 'Wrong public projection'; end if;
 if has_function_privilege('public.repeat_transport_inquiry(uuid)','execute') or
    has_table_privilege('public.saved_transport_locations','select') then
  raise exception 'Guest can read a private template';
 end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000002","aal":"aal1"}';
select public.save_marketplace_profile('Carrier Test',false);
set local role anon;
set local request.jwt.claims='{}';
do $$ begin
 if public.carrier_public_showcase(current_setting('dz.test_showcase')::uuid) is not null then raise exception 'Unpublished fleet available'; end if;
end $$;

set local role authenticated;
set local request.jwt.claims='{"sub":"34000000-0000-0000-0000-000000000002","aal":"aal1"}';
select public.save_marketplace_profile('Carrier Test',true);
reset role;
update public.user_roles set approved=false where user_id='34000000-0000-0000-0000-000000000002' and role='partner';
set local role anon;
set local request.jwt.claims='{}';
do $$ begin
 if public.carrier_public_showcase(current_setting('dz.test_showcase')::uuid) is not null then raise exception 'Suspended carrier showcase available'; end if;
end $$;
rollback;
