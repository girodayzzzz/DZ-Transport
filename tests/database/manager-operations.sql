begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('32000000-0000-0000-0000-000000000001','manager-ops@example.invalid',now()),
 ('32000000-0000-0000-0000-000000000002','first-operator@example.invalid',now()),
 ('32000000-0000-0000-0000-000000000003','second-operator@example.invalid',now()),
 ('32000000-0000-0000-0000-000000000004','customer-ops@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('32000000-0000-0000-0000-000000000001','admin',true),
 ('32000000-0000-0000-0000-000000000002','operator',true),
 ('32000000-0000-0000-0000-000000000003','operator',true);
insert into public.transport_inquiries(id,contact_email,origin,destination,description,status) values
 ('32000000-0000-0000-0000-000000000011','guest-ops@example.invalid','Ptuj','Maribor','Pallet of tools','new_inquiry'),
 ('32000000-0000-0000-0000-000000000012','guest-ops@example.invalid','Ljubljana','Berlin','Furniture','awaiting_carrier_offer'),
 ('32000000-0000-0000-0000-000000000013','guest-ops@example.invalid','Maribor','Graz','Machine parts','awaiting_carrier_offer'),
 ('32000000-0000-0000-0000-000000000014','guest-ops@example.invalid','Celje','Salzburg','Textiles','awaiting_carrier_offer'),
 ('32000000-0000-0000-0000-000000000015','guest-ops@example.invalid','Koper','Trieste','Engine parts','awaiting_carrier_offer'),
 ('32000000-0000-0000-0000-000000000016','guest-ops@example.invalid','Ptuj','Celje','A chair','under_review');
insert into dz_private.inquiry_revisions(inquiry_id,state) values ('32000000-0000-0000-0000-000000000016','submitted');
insert into dz_private.published_loads(inquiry_id,category,origin_country,destination_country,published,test_data,published_at,first_published_at) values
 ('32000000-0000-0000-0000-000000000012','pallet','SI','DE',true,false,now()-interval '2 days',now()-interval '2 days'),
 ('32000000-0000-0000-0000-000000000013','pallet','SI','AT',true,false,now()-interval '2 days',now()-interval '2 days'),
 ('32000000-0000-0000-0000-000000000014','pallet','SI','AT',true,false,now()-interval '3 hours',now()-interval '3 hours'),
 ('32000000-0000-0000-0000-000000000015','pallet','SI','IT',true,true,now()-interval '2 days',now()-interval '2 days');
insert into public.transport_opportunities(id,inquiry_id,partner_id,summary,marketplace)
 values('32000000-0000-0000-0000-000000000050','32000000-0000-0000-0000-000000000013',
 '32000000-0000-0000-0000-000000000004','Fixture offer',true);
insert into public.transport_quotes(inquiry_id,opportunity_id,amount_minor,currency,vat_treatment,valid_until,status,created_at)
 values('32000000-0000-0000-0000-000000000013','32000000-0000-0000-0000-000000000050',
 10000,'EUR','Fixture VAT',current_date+2,'sent',now()-interval '42 hours');

set local role authenticated;
set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 if public.manager_attention() is not null or public.manager_carrier_response() is not null
  or exists(select from public.inquiry_work_tasks()) then raise exception 'Unverified manager received private operations data'; end if;
 begin
  perform public.manager_save_inquiry_task('32000000-0000-0000-0000-000000000011',null,'Review cargo',current_date);
  raise exception 'Task creation bypassed MFA';
 exception when insufficient_privilege then null; end;
end $$;

set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000001","aal":"aal2"}';
do $$
declare report jsonb:=public.manager_carrier_response(); queue jsonb:=public.manager_attention();
 inquiry uuid:='32000000-0000-0000-0000-000000000011'; assigned uuid:='32000000-0000-0000-0000-000000000002';
 due date:=(now() at time zone 'Europe/Ljubljana')::date-1; task uuid;
begin
 if (queue#>'{counts,new}') is distinct from '1'::jsonb or (queue#>'{counts,corrections}') is distinct from '1'::jsonb
  or (queue#>'{counts,noOffers}') is distinct from '2'::jsonb then raise exception 'Queue counts incorrect: %',queue; end if;
 if (report#>'{totals,mature}') is distinct from '2'::jsonb or (report#>'{totals,missed}') is distinct from '1'::jsonb
  or (report#>'{totals,first_offer_hours}') is distinct from '6'::jsonb
  or jsonb_array_length(public.manager_carrier_response(30,'SI','DE')->'cases')<>1
  or jsonb_array_length(public.manager_carrier_response(30,'SI','AT')->'cases')<>0
 then raise exception 'Carrier report incorrect: %',report; end if;
 task:=public.manager_save_inquiry_task(inquiry,assigned,'Review cargo',due);
 if public.manager_save_inquiry_task(inquiry,assigned,'Review cargo',due) is distinct from task then raise exception 'Retry duplicated task'; end if;
 if not exists(select from public.inquiry_work_tasks('overdue') where id=task and inquiry_id=inquiry)
  or exists(select from public.inquiry_work_tasks('today') where id=task) then raise exception 'Task date buckets are wrong'; end if;
 perform set_config('ops.task',task::text,true);
 perform set_config('ops.version',(select updated_at::text from public.inquiry_work_tasks() where id=task),true);
end $$;

set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if not exists(select from public.inquiry_work_tasks('overdue') where id=current_setting('ops.task')::uuid and inquiry_id is null)
  or public.manager_inquiry_task('32000000-0000-0000-0000-000000000011') is not null
  or public.manager_carrier_response() is not null then raise exception 'Operator assignment or scope is wrong'; end if;
end $$;

set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000001","aal":"aal2"}';
select public.manager_save_inquiry_task('32000000-0000-0000-0000-000000000011','32000000-0000-0000-0000-000000000003',
 'Review cargo', (now() at time zone 'Europe/Ljubljana')::date,current_setting('ops.version')::timestamptz);
select set_config('ops.new_version',(select updated_at::text from public.inquiry_work_tasks()),true);
set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
begin
 if exists(select from public.inquiry_work_tasks()) then raise exception 'Former operator still has task'; end if;
 begin
  perform public.complete_inquiry_task(current_setting('ops.task')::uuid,current_setting('ops.new_version')::timestamptz);
  raise exception 'Former operator completed task';
 exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000003","aal":"aal1"}';
do $$
begin
 if not exists(select from public.inquiry_work_tasks('today') where id=current_setting('ops.task')::uuid) then raise exception 'Reassignment missing'; end if;
 begin
  perform public.complete_inquiry_task(current_setting('ops.task')::uuid,current_setting('ops.version')::timestamptz);
  raise exception 'Outdated task completed';
 exception when object_not_in_prerequisite_state then null; end;
end $$;
select public.complete_inquiry_task(current_setting('ops.task')::uuid,current_setting('ops.new_version')::timestamptz);
select public.complete_inquiry_task(current_setting('ops.task')::uuid,current_setting('ops.new_version')::timestamptz);
set local request.jwt.claims='{"sub":"32000000-0000-0000-0000-000000000001","aal":"aal2"}';
do $$
declare task jsonb:=public.manager_inquiry_task('32000000-0000-0000-0000-000000000011');
begin
 if task->'open' is distinct from 'null'::jsonb or jsonb_array_length(task->'history')<>3
  or task#>>'{history,0,event}'<>'completed' or task#>>'{history,1,event}'<>'reassigned'
 then raise exception 'History lost a handover or duplicated a completion: %',task; end if;
end $$;
rollback;
