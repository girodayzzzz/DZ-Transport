begin;

-- Keep elapsed quote listings actionable for managers without reopening carrier access.
create or replace function public.portal_admin_marketplace_work(p_kind text default 'all',p_reference text default '')
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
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
 ) work
 where dz_private.has_role('admin') and (p_kind='all' or work.kind=p_kind)
 and (nullif(btrim(p_reference),'') is null or lower(work.reference)=lower(btrim(p_reference))
   or lower(work.guest_reference)=lower(btrim(p_reference)))
 order by work.submitted_at,work.id limit 50
$$;

notify pgrst,'reload schema';
commit;
