begin;

-- Keep the existing RPC for deployed clients and share its queue rules with the paged RPC.
create function dz_private.manager_work_entries(p_kind text,p_reference text,p_extended boolean)
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text,submitted_at timestamptz)
language sql stable set search_path='' as $$
 select work.kind,work.id,work.reference,work.updated_at,work.status,work.submitted_at from (
  select case when i.status='customer_accepted' then 'allocation' else 'incoming' end kind,i.id,
   i.reference::text as reference,i.updated_at,i.status::text as status,i.created_at as submitted_at,g.client_reference as guest_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where i.archived_at is null and (i.status='customer_accepted' or
   (i.status in ('new_inquiry','under_review') and (p_kind='incoming' or not dz_private.marketplace_publication_candidate(i.id))))
  union all
  select 'awaitingPublication',i.id,i.reference::text,i.updated_at,i.status::text,i.created_at,g.client_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where dz_private.marketplace_publication_candidate(i.id)
   and not exists(select 1 from dz_private.published_loads l where l.inquiry_id=i.id and l.published)
  union all
  select 'publishedWithoutOffers',i.id,i.reference::text,i.updated_at,i.status::text,i.created_at,g.client_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where dz_private.marketplace_open(i.id) and not exists(
   select 1 from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
   where op.inquiry_id=i.id and op.open and op.marketplace and q.status='sent' and q.valid_until>=current_date)
  union all
  select 'expiredPickup',i.id,i.reference::text,i.updated_at,i.status::text,i.created_at,g.client_reference
  from public.transport_inquiries i
  join dz_private.published_loads l on l.inquiry_id=i.id and l.published
  join dz_private.marketplace_load_details d on d.inquiry_id=i.id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where i.archived_at is null and i.status='awaiting_carrier_offer'
   and d.pickup_date<(statement_timestamp() at time zone 'Europe/Ljubljana')::date
   and not exists(select 1 from public.transport_orders o where o.inquiry_id=i.id)
   and not exists(select 1 from dz_private.quick_deals q where q.inquiry_id=i.id and q.cancelled_at is null)
   and not dz_private.has_valid_marketplace_offer(i.id)
  union all
  select 'applications',a.id,coalesce(g.client_reference,a.id::text),
   coalesce(a.updated_at,a.created_at),a.state::text,a.created_at,g.client_reference
  from public.partner_applications a
  left join dz_private.guest_partner_receipts g on g.application_id=a.id
  where a.state='pending'
  union all
  select 'paymentIssues',p.id,i.reference::text,coalesce(last_event.created_at,p.created_at),
   case when p.card_dispute then 'card_dispute' when p.delivery_dispute then 'delivery_dispute'
    else coalesce(p.review_reason,p.state) end,i.created_at,g.client_reference
  from public.transport_payments p join public.transport_inquiries i on i.id=p.inquiry_id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  left join lateral (select created_at from public.payment_activity a where a.payment_id=p.id
   order by created_at desc limit 1) last_event on true
  where not p.superseded and (p.state in ('payment_failed','refund_pending') or p.review_reason is not null or p.card_dispute or p.delivery_dispute)
  union all
  select case when r.state='submitted' then 'corrections' else 'awaitingCustomer' end,
   i.id,i.reference::text,r.created_at,i.status::text,i.created_at,g.client_reference
  from dz_private.inquiry_revisions r join public.transport_inquiries i on i.id=r.inquiry_id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where p_extended and i.archived_at is null and r.state in ('requested','submitted')
  union all
  select 'awaitingCustomer',i.id,i.reference::text,coalesce(p.delivered_at,i.updated_at),
   i.status::text,i.created_at,g.client_reference
  from public.transport_inquiries i join public.transport_payments p on p.inquiry_id=i.id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where p_extended and i.archived_at is null and i.status='delivered' and not p.superseded
   and p.state in ('paid','partially_refunded') and p.delivered_at is not null and p.confirmed_at is null
   and p.review_reason is null and not p.card_dispute and not p.delivery_dispute
  union all
  select 'checkoutWaiting',p.id,i.reference::text,p.created_at,p.state,i.created_at,g.client_reference
  from public.transport_payments p join public.transport_inquiries i on i.id=p.inquiry_id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where p_extended and i.archived_at is null and not p.superseded and p.state='checkout_pending'
   and p.review_reason is null and not p.card_dispute and not p.delivery_dispute
 ) work
 where dz_private.has_role('admin') and (p_kind='all' or work.kind=p_kind)
 and (not p_extended or work.kind not in ('incoming','awaitingPublication') or not exists(
  select 1 from dz_private.inquiry_revisions r where r.inquiry_id=work.id and r.state in ('requested','submitted')))
 and (nullif(btrim(p_reference),'') is null or lower(work.reference)=lower(btrim(p_reference))
   or lower(work.guest_reference)=lower(btrim(p_reference)))
$$;

create or replace function public.portal_admin_marketplace_work(p_kind text default 'all',p_reference text default '')
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
 select * from dz_private.manager_work_entries(p_kind,p_reference,false) work
 order by work.submitted_at,work.id limit 50
$$;

create function public.manager_work_page(p_kind text default 'all',p_reference text default '',
 p_scope text default 'all',p_sort text default 'oldest',p_offset integer default 0,p_payments boolean default true)
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text,submitted_at timestamptz,
 inquiry_id uuid,assignee text,due_on date)
language sql stable security definer set search_path='' as $$
 select w.*,i.id,profile.display_name,t.due_on
 from dz_private.manager_work_entries(p_kind,p_reference,true) w
 left join public.transport_payments p on w.kind in ('paymentIssues','checkoutWaiting') and p.id=w.id
 left join public.transport_inquiries i on i.id=coalesce(p.inquiry_id,w.id) and w.kind<>'applications'
 left join dz_private.inquiry_work_tasks t on t.inquiry_id=i.id and t.completed_at is null
 left join public.profiles profile on profile.id=t.assignee_id
 where (p_payments or w.kind not in ('paymentIssues','checkoutWaiting'))
 and (p_scope='all' or (p_scope='mine' and t.assignee_id=auth.uid())
  or (p_scope='unassigned' and i.id is not null and t.assignee_id is null)
  or (p_scope='customer' and w.kind in ('awaitingCustomer','checkoutWaiting')))
 order by case when p_sort='recent' then w.updated_at end desc nulls last,
  case when p_sort<>'recent' then w.submitted_at end asc nulls last,w.kind,w.id
 limit 21 offset greatest(coalesce(p_offset,0),0)
$$;

create function public.manager_today_work(p_payments boolean default true) returns jsonb
language sql stable security definer set search_path='' as $$
 with local_day as (select (statement_timestamp() at time zone 'Europe/Ljubljana')::date today),
 work as (
  select w.kind,w.id,i.origin,i.destination,w.reference,i.id inquiry_id,w.status,
   d.pickup_date,null::date due_on,w.updated_at,null::text assignee,
   case w.kind when 'paymentIssues' then 1 when 'expiredPickup' then 2 when 'corrections' then 3
    when 'publishedWithoutOffers' then 4 when 'allocation' then 5 else 6 end priority
  from dz_private.manager_work_entries('all','',true) w cross join local_day
  left join public.transport_payments p on w.kind='paymentIssues' and p.id=w.id
  join public.transport_inquiries i on i.id=coalesce(p.inquiry_id,w.id)
  left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
  where (p_payments and w.kind='paymentIssues')
   or w.kind in ('expiredPickup','corrections','allocation','awaitingPublication','incoming')
   or (w.kind='publishedWithoutOffers' and d.pickup_date between local_day.today and local_day.today+2)
  union all
  select 'dueTask',t.id,i.origin,i.destination,i.reference::text,i.id,i.status::text,
   null::date,t.due_on,t.updated_at,profile.display_name,case when t.due_on<local_day.today then 0 else 4 end
  from dz_private.inquiry_work_tasks t join public.transport_inquiries i on i.id=t.inquiry_id
  left join public.profiles profile on profile.id=t.assignee_id cross join local_day
  where t.completed_at is null and t.due_on<=local_day.today
   and i.archived_at is null and i.status not in ('cancelled','completed')
 ), first_per_case as (
  select distinct on (inquiry_id) * from work order by inquiry_id,priority,due_on,pickup_date,updated_at,id
 ), visible as (
  select * from first_per_case order by priority,due_on,pickup_date,updated_at,id limit 8
 )
 select jsonb_build_object('total',(select count(*) from first_per_case),
  'items',coalesce((select jsonb_agg(visible order by priority,due_on,pickup_date,updated_at,id) from visible),'[]'::jsonb))
 where dz_private.has_role('admin')
$$;

create function public.manager_case_activity(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 with allowed as materialized (
  select i.id,i.created_at from public.transport_inquiries i where i.id=p_inquiry and dz_private.has_role('admin')
 ), events as (
  select 'caseSubmitted' kind,a.created_at at_time,null::text state,a.id source from allowed a
  union all
  select 'casePublished',l.first_published_at,null,l.public_id from allowed a
  join dz_private.published_loads l on l.inquiry_id=a.id and not l.test_data where l.first_published_at is not null
  union all
  select 'caseStatus',h.created_at,h.status::text,h.id from allowed a
  join public.transport_status_history h on h.inquiry_id=a.id
  union all
  select 'caseOffer',q.created_at,null,q.id from allowed a
  join public.transport_quotes q on q.inquiry_id=a.id and q.status<>'draft'
  union all
  select 'caseAssigned',t.created_at,null,t.id from allowed a
  join public.transport_orders o on o.inquiry_id=a.id join public.transport_assignments t on t.order_id=o.id
  union all
  select 'caseRevision',r.created_at,'caseRevisionRequested',r.id from allowed a
  join dz_private.inquiry_revisions r on r.inquiry_id=a.id
  union all
  select 'caseRevision',r.submitted_at,'caseRevisionSubmitted',r.id from allowed a
  join dz_private.inquiry_revisions r on r.inquiry_id=a.id where r.submitted_at is not null
  union all
  select 'casePayment',p.created_at,null,p.id from allowed a
  join public.transport_payments p on p.inquiry_id=a.id
  union all
  select 'casePayment',log.created_at,log.event,p.id from allowed a
  join public.transport_payments p on p.inquiry_id=a.id join public.payment_activity log on log.payment_id=p.id
  where log.event in ('paid','payment_failed','expired','refund','refund_pending','refunded',
   'confirmation_overdue','card_dispute','delivery_dispute')
  union all
  select 'caseAgreement',g.accepted_at,null,g.order_id from allowed a
  join public.transport_orders o on o.inquiry_id=a.id join dz_private.booking_agreements g on g.order_id=o.id
 ), recent as (select * from events order by at_time desc,kind,source limit 30)
 select jsonb_build_object(
  'events',coalesce((select jsonb_agg(recent order by at_time desc,kind,source) from recent),'[]'::jsonb),
  'payments',coalesce((select jsonb_agg(pay order by created_at desc,id) from (
   select p.id,p.created_at,case when p.card_dispute then 'card_dispute' when p.delivery_dispute then 'delivery_dispute'
    when p.review_reason is not null then 'casePaymentReview' else p.state end state
   from public.transport_payments p where p.inquiry_id=a.id and not p.superseded
   order by p.created_at desc,p.id limit 10
  ) pay),'[]'::jsonb),
  'reminders',(select jsonb_build_object('last_queued',max(e.created_at),'last_accepted',max(e.delivered_at),
   'total',count(*),'accepted',count(*) filter(where e.delivered_at is not null),
   'exhausted',count(*) filter(where e.delivered_at is null and e.attempts>=8 and
    (e.lease_id is null or e.next_attempt_at<=statement_timestamp())),
   'expired',count(*) filter(where e.delivered_at is null and e.attempts<8 and e.created_at<statement_timestamp()-interval '23 hours'))
   from dz_private.email_alerts e where e.inquiry_id=a.id and e.event='route_nudge'))
 from allowed a
$$;

create function public.manager_carrier_coverage(p_days integer default 30,p_origin text default null,
 p_destination text default null,p_offset integer default 0,p_category text default null) returns jsonb
language sql stable security definer set search_path='' as $$
 with published as (
  select i.id,i.reference,i.origin,i.destination,i.status::text,l.origin_country,l.destination_country,l.category,l.first_published_at,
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
 ), categories as (
  select origin_country,destination_country,category,count(*) sample,count(*) filter(where not answered) missed
  from measured where mature group by origin_country,destination_country,category
  order by missed desc,sample desc,origin_country,destination_country,category limit 20
 ), delayed as (
  select * from measured where mature and not answered and (p_origin is null or origin_country=p_origin)
   and (p_destination is null or destination_country=p_destination) and (p_category is null or category=p_category)
 ), selected as (
  select id,reference,origin,destination,status,first_published_at,first_offer
  from delayed order by first_published_at desc,id limit 21 offset greatest(coalesce(p_offset,0),0)
 )
 select jsonb_build_object('totals',to_jsonb(totals),
  'routes',coalesce((select jsonb_agg(routes order by missed desc,sample desc,origin_country,destination_country) from routes),'[]'::jsonb),
  'categories',coalesce((select jsonb_agg(categories order by missed desc,sample desc,origin_country,destination_country,category) from categories),'[]'::jsonb),
  'cases',coalesce((select jsonb_agg(selected order by first_published_at desc,id) from selected),'[]'::jsonb))
 from totals where dz_private.has_role('admin') and p_days in (7,30,90)
$$;

revoke execute on function dz_private.manager_work_entries(text,text,boolean) from public,anon,authenticated;
revoke execute on function public.manager_work_page(text,text,text,text,integer,boolean),public.manager_today_work(boolean),
 public.manager_case_activity(uuid),public.manager_carrier_coverage(integer,text,text,integer,text)
 from public,anon,authenticated;
grant execute on function public.manager_work_page(text,text,text,text,integer,boolean),public.manager_today_work(boolean),
 public.manager_case_activity(uuid),public.manager_carrier_coverage(integer,text,text,integer,text) to authenticated;
notify pgrst,'reload schema';
commit;
