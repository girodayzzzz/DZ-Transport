begin;

create table dz_private.inquiry_work_tasks (
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null references public.transport_inquiries on delete cascade,
 assignee_id uuid references auth.users on delete set null,
 description text not null check(length(btrim(description)) between 1 and 500),
 due_on date not null,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz
);
create unique index inquiry_work_task_open on dz_private.inquiry_work_tasks(inquiry_id) where completed_at is null;
create index inquiry_work_task_due on dz_private.inquiry_work_tasks(assignee_id,due_on,id) where completed_at is null;

create table dz_private.inquiry_work_task_history (
 id bigint generated always as identity primary key,
 task_id uuid not null references dz_private.inquiry_work_tasks on delete cascade,
 actor_id uuid references auth.users on delete set null,
 event text not null check(event in ('created','updated','reassigned','completed')),
 snapshot jsonb not null,
 created_at timestamptz not null default clock_timestamp()
);
create index inquiry_work_task_history_lookup on dz_private.inquiry_work_task_history(task_id,id desc);
alter table dz_private.inquiry_work_tasks enable row level security;
alter table dz_private.inquiry_work_task_history enable row level security;
revoke all on dz_private.inquiry_work_tasks,dz_private.inquiry_work_task_history from public,anon,authenticated;

create function public.manager_inquiry_task(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('open',to_jsonb(task),
  'editable',i.archived_at is null and i.status not in ('cancelled','completed'),
  'assignees',coalesce((select jsonb_agg(a order by a.label,a.id) from (
   select distinct u.id,coalesce(nullif(btrim(p.display_name),''),u.email,u.id::text) label
   from public.user_roles r join auth.users u on u.id=r.user_id
   left join public.profiles p on p.id=u.id
   where r.role in ('admin','operator') and r.approved and u.email_confirmed_at is not null
  ) a),'[]'::jsonb),
  'history',coalesce((select jsonb_agg(h order by h.id desc) from (
   select e.id,e.event,e.created_at,e.snapshot->>'description' description,e.snapshot->>'due_on' due_on,
    coalesce(nullif(btrim(p.display_name),''),u.email) assignee
   from dz_private.inquiry_work_task_history e
   join dz_private.inquiry_work_tasks t on t.id=e.task_id
   left join auth.users u on u.id=(e.snapshot->>'assignee_id')::uuid
   left join public.profiles p on p.id=u.id
   where t.inquiry_id=i.id order by e.id desc limit 20
  ) h),'[]'::jsonb))
 from public.transport_inquiries i
 left join dz_private.inquiry_work_tasks task on task.inquiry_id=i.id and task.completed_at is null
 where i.id=p_inquiry and dz_private.has_role('admin')
$$;

create function public.manager_save_inquiry_task(p_inquiry uuid,p_assignee uuid,p_description text,p_due date,p_version timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare task dz_private.inquiry_work_tasks; event_type text;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 if nullif(btrim(p_description),'') is null or length(btrim(p_description))>500
  or not coalesce(isfinite(p_due),false) then raise exception 'Invalid task' using errcode='22023'; end if;
 perform 1 from public.transport_inquiries where id=p_inquiry and archived_at is null
  and status not in ('cancelled','completed') for update;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_assignee is not null and not exists(select from public.user_roles r join auth.users u on u.id=r.user_id
  where r.user_id=p_assignee and r.role in ('admin','operator') and r.approved and u.email_confirmed_at is not null)
 then raise exception 'Inactive assignee' using errcode='22023'; end if;
 select * into task from dz_private.inquiry_work_tasks where inquiry_id=p_inquiry and completed_at is null for update;
 if found and (task.assignee_id,task.description,task.due_on)
  is not distinct from (p_assignee,btrim(p_description),p_due) then return task.id; end if;
 if task.updated_at is distinct from p_version then raise exception 'Task changed' using errcode='55000'; end if;
 if task.id is null then
  event_type:='created';
  insert into dz_private.inquiry_work_tasks(inquiry_id,assignee_id,description,due_on)
  values(p_inquiry,p_assignee,btrim(p_description),p_due) returning * into task;
 else
  event_type:=case when task.assignee_id is distinct from p_assignee then 'reassigned' else 'updated' end;
  update dz_private.inquiry_work_tasks set assignee_id=p_assignee,description=btrim(p_description),due_on=p_due,
   updated_at=clock_timestamp() where id=task.id returning * into task;
 end if;
 insert into dz_private.inquiry_work_task_history(task_id,actor_id,event,snapshot)
 values(task.id,auth.uid(),event_type,to_jsonb(task));
 return task.id;
end $$;

create function public.complete_inquiry_task(p_task uuid,p_version timestamptz)
returns void language plpgsql security definer set search_path='' as $$
declare task dz_private.inquiry_work_tasks;
begin
 select * into task from dz_private.inquiry_work_tasks where id=p_task for update;
 if not found or not (dz_private.has_role('admin') or (task.assignee_id is not distinct from auth.uid() and dz_private.has_role('operator'))) then
  raise exception 'Unavailable' using errcode='42501';
 end if;
 if task.completed_at is not null then return; end if;
 if task.updated_at is distinct from p_version then raise exception 'Task changed' using errcode='55000'; end if;
 update dz_private.inquiry_work_tasks set completed_at=clock_timestamp(),updated_at=clock_timestamp()
 where id=task.id returning * into task;
 insert into dz_private.inquiry_work_task_history(task_id,actor_id,event,snapshot)
 values(task.id,auth.uid(),'completed',to_jsonb(task));
end $$;

create function public.inquiry_work_tasks(p_range text default 'all',p_offset integer default 0)
returns table(id uuid,inquiry_id uuid,reference uuid,description text,due_on date,due_state text,updated_at timestamptz,assignee text)
language sql stable security definer set search_path='' as $$
 select t.id,case when access.manager then i.id end,i.reference,t.description,t.due_on,
  case when t.due_on<local.today then 'overdue' when t.due_on=local.today then 'today' else 'upcoming' end,
  t.updated_at,coalesce(nullif(btrim(p.display_name),''),u.email)
 from dz_private.inquiry_work_tasks t join public.transport_inquiries i on i.id=t.inquiry_id
 left join auth.users u on u.id=t.assignee_id left join public.profiles p on p.id=t.assignee_id
 cross join lateral (select dz_private.has_role('admin') manager,dz_private.has_role('operator') operator) access
 cross join lateral (select (statement_timestamp() at time zone 'Europe/Ljubljana')::date today) local
 where (access.manager or (access.operator and t.assignee_id=auth.uid()))
  and t.completed_at is null and i.archived_at is null and i.status not in ('cancelled','completed')
  and (p_range='all' or (p_range='today' and t.due_on=local.today)
   or (p_range='overdue' and t.due_on<local.today) or (p_range='upcoming' and t.due_on>local.today))
 order by t.due_on,t.id limit 21 offset greatest(coalesce(p_offset,0),0)
$$;

create function public.manager_attention(p_kind text default 'all',p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
 with entries as (
  select i.id,i.reference,i.origin,i.destination,i.created_at,i.status::text,l.published_at,
   case when i.status='delivered' and exists(
    select from public.transport_payments p where p.inquiry_id=i.id and p.state in ('paid','partially_refunded')
     and p.delivered_at is not null and p.confirmed_at is null and not p.delivery_dispute and not p.card_dispute
     and p.review_reason is null
   ) then 'customer' when i.status in ('customer_accepted','delivered') then 'manager' end next_actor,
   case when r.state='submitted' then 'corrections'
    when r.state is distinct from 'requested' and i.status in ('new_inquiry','under_review') then 'new'
    when l.published and dz_private.marketplace_open(i.id) and not exists(
     select from public.transport_quotes q join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace and op.open
     where q.inquiry_id=i.id and q.status='sent' and q.valid_until>=current_date) then 'noOffers'
    when i.status in ('customer_accepted','carrier_assigned','scheduled','picked_up','in_transit','delivered') then 'active'
   end kind
  from public.transport_inquiries i
  left join dz_private.published_loads l on l.inquiry_id=i.id and not l.test_data
  left join dz_private.inquiry_revisions r on r.inquiry_id=i.id and r.state in ('requested','submitted')
  where dz_private.has_role('admin') and i.archived_at is null
   and i.status in ('new_inquiry','under_review','awaiting_carrier_offer','customer_accepted','carrier_assigned','scheduled','picked_up','in_transit','delivered')
 ), numbered as (
  select *,row_number() over(partition by kind order by case when kind='noOffers' then published_at else created_at end,id) rank
  from entries where kind is not null
 ), selected as (
  select * from numbered where (p_kind='all' and rank<=4)
   or (p_kind=kind and rank>greatest(coalesce(p_offset,0),0) and rank<=greatest(coalesce(p_offset,0),0)::bigint+20)
 )
 select jsonb_build_object(
  'counts',coalesce((select jsonb_object_agg(kind,n) from (select kind,count(*) n from numbered group by kind) totals),'{}'::jsonb),
  'items',coalesce((select jsonb_agg(selected order by kind,rank) from selected),'[]'::jsonb))
 where dz_private.has_role('admin')
$$;

create function public.manager_carrier_response(p_days integer default 30,p_origin text default null,
 p_destination text default null,p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
 with published as (
  select i.id,i.reference,i.origin,i.destination,i.status::text,l.origin_country,l.destination_country,l.first_published_at,
   (select min(q.created_at) from public.transport_quotes q
    join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace
    where q.inquiry_id=i.id and q.status<>'draft' and q.created_at>=l.first_published_at) first_offer
  from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
  where dz_private.has_role('admin') and p_days in (7,30,90) and not l.test_data
   and l.first_published_at>=statement_timestamp()-make_interval(days=>p_days)
   and not exists(select from dz_private.quick_deals d where d.inquiry_id=i.id)
 ), measured as (
  select *,first_published_at<=statement_timestamp()-interval '24 hours' mature,
   first_offer is not null and first_offer<=first_published_at+interval '24 hours' answered
  from published
 ), totals as (
  select count(*) filter(where mature) mature,count(*) filter(where mature and not answered) missed,
   avg(extract(epoch from first_offer-first_published_at)/3600) first_offer_hours,
   count(first_offer) answered_sample
  from measured
 ), routes as (
  select origin_country,destination_country,count(*) sample,count(*) filter(where not answered) missed
  from measured where mature group by origin_country,destination_country order by missed desc,sample desc,origin_country,destination_country limit 20
 ), delayed as (
  select * from measured where mature and not answered and (p_origin is null or origin_country=p_origin)
   and (p_destination is null or destination_country=p_destination)
 ), selected as (
  select id,reference,origin,destination,status,first_published_at,first_offer
  from delayed order by first_published_at desc,id limit 21 offset greatest(coalesce(p_offset,0),0)
 )
 select jsonb_build_object('totals',to_jsonb(totals),
  'routes',coalesce((select jsonb_agg(routes order by missed desc,sample desc,origin_country,destination_country) from routes),'[]'::jsonb),
  'cases',coalesce((select jsonb_agg(selected order by first_published_at desc,id) from selected),'[]'::jsonb))
 from totals where dz_private.has_role('admin') and p_days in (7,30,90)
$$;

revoke execute on function public.manager_inquiry_task(uuid),public.manager_save_inquiry_task(uuid,uuid,text,date,timestamptz),
 public.complete_inquiry_task(uuid,timestamptz),public.inquiry_work_tasks(text,integer),public.manager_attention(text,integer),
 public.manager_carrier_response(integer,text,text,integer) from public,anon,authenticated;
grant execute on function public.manager_inquiry_task(uuid),public.manager_save_inquiry_task(uuid,uuid,text,date,timestamptz),
 public.complete_inquiry_task(uuid,timestamptz),public.inquiry_work_tasks(text,integer),public.manager_attention(text,integer),
 public.manager_carrier_response(integer,text,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
