begin;

drop function public.portal_admin_work(text,text);
create function public.portal_admin_work(p_kind text default 'all',p_reference text default '')
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text,submitted_at timestamptz)
language sql stable security definer set search_path='' as $$
 select work.kind,work.id,work.reference,work.updated_at,work.status,work.submitted_at from (
  select case when i.status='customer_accepted' then 'allocation' else 'incoming' end kind,i.id,
   i.reference::text as reference,i.updated_at,i.status::text as status,i.created_at as submitted_at,g.client_reference as guest_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where i.archived_at is null and i.status in ('new_inquiry','under_review','customer_accepted')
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

revoke execute on function public.portal_admin_work(text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_work(text,text) to authenticated;
commit;
