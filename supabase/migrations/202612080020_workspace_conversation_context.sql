begin;

-- Keep contact details out of the inbox. Context follows the same policy as message access.
create function public.portal_conversation_context()
returns table(id uuid,order_id uuid,reference uuid,origin text,destination text,participant text)
language sql stable security definer set search_path='' as $$
 select c.id,c.order_id,c.reference,i.origin,i.destination,
  case when i.customer_id=auth.uid() then nullif(btrim(co.name),'')
       else nullif(btrim(p.display_name),'') end
 from public.transport_conversations c
 join public.transport_orders o on o.id=c.order_id
 join public.transport_inquiries i on i.id=o.inquiry_id
 left join public.companies co on co.owner_id=c.partner_id
 left join public.profiles p on p.id=i.customer_id
 where c.closed_at is null and dz_private.can_chat(c.id)
 order by c.created_at desc,c.id limit 100;
$$;
revoke execute on function public.portal_conversation_context() from public,anon;
grant execute on function public.portal_conversation_context() to authenticated;

-- Use the message cursor for linked notices. The timestamp fallback preserves unread
-- behavior for notifications created before the message ID was recorded.
create or replace function public.mark_portal_conversation_read(p_conversation uuid,p_message uuid)
returns void language sql security definer set search_path='' as $$
 update public.notifications n set read_at=clock_timestamp()
 from public.transport_messages m
 where m.id=p_message and m.conversation_id=p_conversation and dz_private.can_chat(p_conversation)
  and n.conversation_id=p_conversation and n.event='transport_message'
  and n.recipient_id=auth.uid() and n.read_at is null
  and ((n.message_id is null and n.created_at<=m.created_at) or exists (
   select 1 from public.transport_messages received where received.id=n.message_id
    and received.conversation_id=p_conversation
    and (received.created_at,received.id)<=(m.created_at,m.id)
  ));
$$;

-- Show the public guest application reference in the existing MFA-gated queue.
create or replace function public.portal_admin_work(p_kind text default 'all',p_reference text default '')
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text)
language sql stable security definer set search_path='' as $$
 select work.kind,work.id,work.reference,work.updated_at,work.status from (
  select case when i.status='customer_accepted' then 'allocation' else 'incoming' end kind,i.id,
   i.reference::text as reference,i.updated_at,i.status::text as status,g.client_reference as guest_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where i.archived_at is null and i.status in ('new_inquiry','under_review','customer_accepted')
  union all
  select 'applications',a.id,coalesce(g.client_reference,a.id::text),
   coalesce(a.updated_at,a.created_at),a.state::text,g.client_reference
  from public.partner_applications a
  left join dz_private.guest_partner_receipts g on g.application_id=a.id
  where a.state='pending'
  union all
  select 'paymentIssues',p.id,i.reference::text,coalesce(last_event.created_at,p.created_at),
   case when p.card_dispute then 'card_dispute' when p.delivery_dispute then 'delivery_dispute'
    else coalesce(p.review_reason,p.state) end,g.client_reference
  from public.transport_payments p join public.transport_inquiries i on i.id=p.inquiry_id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  left join lateral (select created_at from public.payment_activity a where a.payment_id=p.id
   order by created_at desc limit 1) last_event on true
  where not p.superseded and (p.state in ('payment_failed','refund_pending') or p.review_reason is not null or p.card_dispute or p.delivery_dispute)
 ) work
 where dz_private.has_role('admin') and (p_kind='all' or work.kind=p_kind)
 and (nullif(btrim(p_reference),'') is null or lower(work.reference)=lower(btrim(p_reference))
   or lower(work.guest_reference)=lower(btrim(p_reference)))
 order by work.updated_at,work.id limit 50
$$;

commit;
