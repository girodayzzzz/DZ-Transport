begin;
insert into auth.users values
 ('24000000-0000-0000-0000-000000000001','customer@example.invalid',now()),
 ('24000000-0000-0000-0000-000000000002','carrier@example.invalid',now()),
 ('24000000-0000-0000-0000-000000000003','second@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('24000000-0000-0000-0000-000000000002','partner',true),
 ('24000000-0000-0000-0000-000000000003','partner',true);

set local role authenticated;
set local request.jwt.claims='{"sub":"24000000-0000-0000-0000-000000000002","aal":"aal1"}';
select public.save_carrier_route_digest(
 array['SI','DE','cargo','Ljubljana','','50','',''],true,array['SI-10'],null,null
);
do $$
begin
 if public.carrier_route_digest()->>'enabled'<>'true' then raise exception 'Preference missing'; end if;
 if has_function_privilege(current_user,'public.claim_carrier_route_digest()','execute') then
  raise exception 'Carrier can claim emails';
 end if;
end $$;
set local request.jwt.claims='{"sub":"24000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if public.carrier_route_digest() is not null then raise exception 'Other carrier preference leaked'; end if;
end $$;

reset role;
insert into public.transport_inquiries(id,customer_id,contact_email,origin,destination,description,status) values
 ('24100000-0000-0000-0000-000000000001','24000000-0000-0000-0000-000000000001','customer@example.invalid','SI','DE','Cargo','awaiting_carrier_offer'),
 ('24100000-0000-0000-0000-000000000002','24000000-0000-0000-0000-000000000001','customer@example.invalid','SI','DE','Cargo','awaiting_carrier_offer');
insert into dz_private.published_loads(inquiry_id,category,origin_country,destination_country,published,pickup_place,test_data) values
 ('24100000-0000-0000-0000-000000000001','cargo','SI','DE',true,'SI-11',false),
 ('24100000-0000-0000-0000-000000000002','cargo','SI','DE',true,'SI-10',true);
update dz_private.carrier_route_digests set after_publication=now()-interval '1 minute';
do $$
begin
 if exists(select from public.claim_carrier_route_digest()) then raise exception 'Unmatched or test cargo included'; end if;
end $$;
update dz_private.published_loads set test_data=false where inquiry_id='24100000-0000-0000-0000-000000000002';
do $$
declare job record;
begin
 select * into job from public.claim_carrier_route_digest();
 if job.email is distinct from 'carrier@example.invalid' then raise exception 'Matching cargo not claimed'; end if;
 if exists(select from public.claim_carrier_route_digest()) then raise exception 'Double claim'; end if;
 perform public.finish_carrier_route_digest(job.id,job.lease_id,true);
 if exists(select from public.claim_carrier_route_digest()) then raise exception 'Second daily summary'; end if;
end $$;
rollback;
