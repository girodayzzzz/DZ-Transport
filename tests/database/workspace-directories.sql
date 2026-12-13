begin;
update dz_private.payment_settings set enabled=true;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('30000000-0000-0000-0000-000000000001','customer@example.invalid',now(),'{"dz_signup_intent":"customer"}'),
 ('30000000-0000-0000-0000-000000000002','pending@example.invalid',null,'{"dz_signup_intent":"carrier"}'),
 ('30000000-0000-0000-0000-000000000003','multi@example.invalid',now(),'{"dz_signup_intent":"customer"}'),
 ('30000000-0000-0000-0000-000000000004','operator@example.invalid',now(),'{}'),
 ('30000000-0000-0000-0000-000000000005','carrier@example.invalid',now(),'{"dz_signup_intent":"carrier"}');
insert into public.user_roles(user_id,role,approved) values
 ('30000000-0000-0000-0000-000000000003','admin',true),
 ('30000000-0000-0000-0000-000000000003','partner',true),
 ('30000000-0000-0000-0000-000000000004','operator',true),
 ('30000000-0000-0000-0000-000000000005','partner',true);
insert into public.partner_applications(applicant_id,state) values ('30000000-0000-0000-0000-000000000002','pending');

set local role service_role;
select set_config('workspace.reference',public.ingest_account_inquiry(
 'DZT-20261213-OLDCAR',repeat('c',64),'customer@example.invalid','Murska Sobota','Maribor','car','{"language":"sl"}',
 '30000000-0000-0000-0000-000000000001')::text,true);
select public.ingest_account_inquiry(
 'DZT-20261213-OLDCAR',repeat('c',64),'customer@example.invalid','Murska Sobota','Maribor','car','{"language":"sl"}',
 '30000000-0000-0000-0000-000000000001');
reset role;
select set_config('workspace.inquiry',(select id::text from public.transport_inquiries where reference=current_setting('workspace.reference')::uuid),true);
insert into public.transport_payments(id,inquiry_id,customer_id,partner_id,kind,state,gross_minor,terms,expires_at,created_at,delivered_at)
 values
 ('30000000-0000-0000-0000-000000000011',current_setting('workspace.inquiry')::uuid,
 '30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000005','quote','paid',50000,'{}',now(),'2025-01-10T10:00:00Z',now()),
 ('30000000-0000-0000-0000-000000000012',current_setting('workspace.inquiry')::uuid,
 '30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000005','quote','expired',50000,'{}',now(),'2025-01-10T10:00:00Z',null),
 ('30000000-0000-0000-0000-000000000013',current_setting('workspace.inquiry')::uuid,
 '30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003','quote','expired',50000,'{}',now(),'2025-01-10T10:00:00Z',null);

set local role authenticated;
set local request.jwt.claims='{"sub":"30000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if (select count(*) from public.transport_inquiries where reference=current_setting('workspace.reference')::uuid)<>1
  or public.transport_request_page(current_setting('workspace.reference')) is null then raise exception 'Customer receipt missing'; end if;
end $$;
do $$
declare actor record;
begin
 if has_function_privilege('anon','public.manager_user_directory(text,text,text,text,integer,integer)','execute') then
  raise exception 'Anonymous can call the directory';
 end if;
 for actor in select * from (values
  ('30000000-0000-0000-0000-000000000001','aal2'),
  ('30000000-0000-0000-0000-000000000004','aal2'),
  ('30000000-0000-0000-0000-000000000005','aal2'),
  ('30000000-0000-0000-0000-000000000003','aal1')
 ) sample(id,aal) loop
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor.id,'aal',actor.aal)::text,true);
  begin
   perform public.manager_user_directory();
   raise exception 'Directory allowed actor %',actor.id;
  exception when insufficient_privilege then null;
  end;
 end loop;
end $$;
set local request.jwt.claims='{"sub":"30000000-0000-0000-0000-000000000005","aal":"aal1"}';
select public.carrier_workspace_invoice('30000000-0000-0000-0000-000000000011',encode(convert_to('%PDF-fixture','UTF8'),'base64'));
do $$
begin
 if (select (payment).id from public.carrier_transaction_page('oldcar','2025-01-10','2025-01-10','all',1,1))
    is distinct from '30000000-0000-0000-0000-000000000011'::uuid
  or (select count(*) from public.carrier_transaction_page('',null,null,'paid'))<>1 then raise exception 'Finance filters or tie breaking'; end if;
end $$;
set local request.jwt.claims='{"sub":"30000000-0000-0000-0000-000000000003","aal":"aal2"}';
do $$
begin
 if (select count(*) from public.manager_user_directory())<>5
  or (select roles from public.manager_user_directory('multi'))<>array['admin','customer','partner']
  or (select count(*) from public.manager_user_directory('','unconfirmed','partner','pending'))<>1
  or (select count(*) from public.manager_user_directory('','all','all','all',1,1))<>1
  or (select customer_id from public.transport_inquiries where reference=current_setting('workspace.reference')::uuid)
    is distinct from '30000000-0000-0000-0000-000000000001'::uuid then
  raise exception 'Manager workspace results incorrect';
 end if;
 if exists(select 1 from public.carrier_transaction_page() where (payment).partner_id<>auth.uid()) then
  raise exception 'Dual-role carrier can read another carrier payment';
 end if;
 begin
  perform public.carrier_workspace_invoice('30000000-0000-0000-0000-000000000011',null);
  raise exception 'Dual-role carrier can open another carrier invoice';
 exception when insufficient_privilege then null;
 end;
end $$;
rollback;
