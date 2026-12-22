begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('35000000-0000-0000-0000-000000000001','manager35@example.invalid',now()),
 ('35000000-0000-0000-0000-000000000002','operator35@example.invalid',now()),
 ('35000000-0000-0000-0000-000000000003','carrier35@example.invalid',now()),
 ('35000000-0000-0000-0000-000000000004','customer35@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values
 ('35000000-0000-0000-0000-000000000001','admin',true),
 ('35000000-0000-0000-0000-000000000002','operator',true),
 ('35000000-0000-0000-0000-000000000003','partner',true);
insert into public.transport_inquiries(id,contact_email,origin,destination,description,status,created_at)
 select ('35000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid,'private@example.invalid','Ptuj','Maribor',
 'Pallets','new_inquiry',now()-make_interval(mins=>100-n) from generate_series(100,160) n;
insert into public.transport_inquiries(id,contact_email,origin,destination,description,status) values
 ('35000000-0000-0000-0000-000000000010','private@example.invalid','Ljubljana','Berlin','Furniture','awaiting_carrier_offer'),
 ('35000000-0000-0000-0000-000000000011','private@example.invalid','Ljubljana','Munich','Pallets','awaiting_carrier_offer'),
 ('35000000-0000-0000-0000-000000000012','private@example.invalid','Ljubljana','Graz','Vehicle','scheduled'),
 ('35000000-0000-0000-0000-000000000013','private@example.invalid','Ljubljana','Graz','Parcel','under_review'),
 ('35000000-0000-0000-0000-000000000014','private@example.invalid','Ljubljana','Graz','Parcel','under_review'),
 ('35000000-0000-0000-0000-000000000015','private@example.invalid','Ljubljana','Graz','Vehicle','awaiting_carrier_offer'),
 ('35000000-0000-0000-0000-000000000016','private@example.invalid','Ljubljana','Graz','Vehicle','awaiting_carrier_offer');
insert into dz_private.published_loads(inquiry_id,category,origin_country,destination_country,published,test_data,published_at,first_published_at) values
 ('35000000-0000-0000-0000-000000000010','moving','SI','DE',true,false,now()-interval '2 days',now()-interval '2 days'),
 ('35000000-0000-0000-0000-000000000011','pallet','SI','DE',true,false,now()-interval '2 days',now()-interval '2 days'),
 ('35000000-0000-0000-0000-000000000015','vehicle','SI','AT',true,true,now()-interval '2 days',now()-interval '2 days');
insert into dz_private.marketplace_load_details(inquiry_id,pickup_date) values
 ('35000000-0000-0000-0000-000000000010',(now() at time zone 'Europe/Ljubljana')::date+1),
 ('35000000-0000-0000-0000-000000000011',(now() at time zone 'Europe/Ljubljana')::date+5);
insert into dz_private.inquiry_revisions(inquiry_id,state) values
 ('35000000-0000-0000-0000-000000000013','requested'),('35000000-0000-0000-0000-000000000014','submitted');
insert into dz_private.inquiry_work_tasks(inquiry_id,assignee_id,description,due_on) values
 ('35000000-0000-0000-0000-000000000100','35000000-0000-0000-0000-000000000001','Check cargo',(now() at time zone 'Europe/Ljubljana')::date-1);
insert into public.transport_payments(id,inquiry_id,kind,state,gross_minor,terms,expires_at) values
 ('35000000-0000-0000-0000-000000000020','35000000-0000-0000-0000-000000000012','quote','payment_failed',10000,'{}',now()),
 ('35000000-0000-0000-0000-000000000021','35000000-0000-0000-0000-000000000016','quote','checkout_pending',10000,'{}',now());
insert into dz_private.email_alerts(recipient_id,event,inquiry_id,attempts,created_at,delivered_at) values
 ('35000000-0000-0000-0000-000000000002','route_nudge','35000000-0000-0000-0000-000000000010',8,now(),null),
 ('35000000-0000-0000-0000-000000000003','route_nudge','35000000-0000-0000-0000-000000000010',1,now(),now()),
 ('35000000-0000-0000-0000-000000000001','route_nudge','35000000-0000-0000-0000-000000000010',0,now()-interval '24 hours',null);

set local role authenticated;
set local request.jwt.claims='{"sub":"35000000-0000-0000-0000-000000000001","aal":"aal2"}';
do $$
declare today jsonb:=public.manager_today_work(); activity jsonb:=public.manager_case_activity('35000000-0000-0000-0000-000000000010');
 coverage jsonb:=public.manager_carrier_coverage(30,'SI','DE',0,'pallet');
begin
 if (select count(*) from public.portal_admin_marketplace_work('incoming'))<>50
  or (select count(*) from public.manager_work_page('incoming','', 'all','oldest',40))<>21
  or (select count(*) from public.manager_work_page('incoming','', 'all','oldest',60))<>1
  or exists((select id from public.manager_work_page('incoming','', 'all','oldest',0) limit 20)
   intersect select id from public.manager_work_page('incoming','', 'all','oldest',20))
 then raise exception 'Queue paging differs from the declared result boundaries'; end if;
 if (select count(*) from public.manager_work_page('all','','mine'))<>1
  or exists(select from public.manager_work_page('all','','unassigned') where id='35000000-0000-0000-0000-000000000100')
  or (select count(*) from public.manager_work_page('all','','customer'))<>2
  or exists(select from public.manager_work_page('incoming') where id='35000000-0000-0000-0000-000000000014')
 then raise exception 'Queue scopes or revisions are incorrect'; end if;
 if today#>>'{items,0,kind}' is distinct from 'dueTask'
  or not jsonb_path_exists(today,'$.items[*] ? (@.id == "35000000-0000-0000-0000-000000000020")')
  or not jsonb_path_exists(today,'$.items[*] ? (@.id == "35000000-0000-0000-0000-000000000010")')
  or jsonb_path_exists(today,'$.items[*] ? (@.id == "35000000-0000-0000-0000-000000000011" || @.id == "35000000-0000-0000-0000-000000000021")')
 then raise exception 'Priorities are wrong: %',today; end if;
 if activity#>'{reminders,total}' is distinct from '3'::jsonb or activity#>'{reminders,accepted}' is distinct from '1'::jsonb
  or activity#>'{reminders,exhausted}' is distinct from '1'::jsonb or activity#>'{reminders,expired}' is distinct from '1'::jsonb
  or activity::text like '%example.invalid%' then raise exception 'Unsafe or incorrect reminders: %',activity; end if;
 if jsonb_array_length(coverage->'categories')<>2 or jsonb_array_length(coverage->'cases')<>1
  or coverage#>>'{cases,0,id}' is distinct from '35000000-0000-0000-0000-000000000011'
 then raise exception 'Coverage filter or test-data exclusion failed: %',coverage; end if;
end $$;

do $$
declare actor text;
begin
 for actor in select unnest(array[
  '{"sub":"35000000-0000-0000-0000-000000000001","aal":"aal1"}',
  '{"sub":"35000000-0000-0000-0000-000000000002","aal":"aal2"}',
  '{"sub":"35000000-0000-0000-0000-000000000003","aal":"aal2"}'
 ]) loop
  perform set_config('request.jwt.claims',actor,true);
  if exists(select from public.manager_work_page()) or public.manager_today_work() is not null
   or public.manager_case_activity('35000000-0000-0000-0000-000000000010') is not null
   or public.manager_carrier_coverage() is not null
  then raise exception 'Unauthorized role can access manager operations'; end if;
 end loop;
end $$;
reset role;
set local role anon;
do $$
begin
 if has_function_privilege('public.manager_case_activity(uuid)','execute')
 or has_function_privilege('public.manager_today_work(boolean)','execute') then raise exception 'Anonymous access'; end if;
end $$;
rollback;
