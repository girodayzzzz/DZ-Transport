begin;

alter table public.notifications
 add column inquiry_id uuid references public.transport_inquiries on delete cascade,
 add column payment_id uuid references public.transport_payments on delete cascade,
 add column target_state text,
 add column message_id uuid references public.transport_messages on delete cascade;
alter table public.notifications drop constraint notifications_event_check,
 add constraint notifications_event_check check (event in ('inquiry_received','partner_applied','offer_prepared','offer_accepted',
 'status_changed','quick_deal_requested','quick_deal_reserved','transport_message','booking_cancellation','booking_commission',
 'portal_offer','portal_assignment','portal_payment'));
create index portal_unread_notifications on public.notifications(recipient_id,created_at desc,id) where read_at is null;
create index portal_message_cursor on public.transport_messages(conversation_id,created_at desc,id desc);

create function dz_private.portal_notice_allowed(p_event text,p_inquiry uuid,p_payment uuid,p_chat uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select dz_private.confirmed() and (
  (p_event='transport_message' and dz_private.can_chat(p_chat))
  or (p_event<>'transport_message' and dz_private.has_role('admin'))
  or (not exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin' and approved)
    and (case
    when p_payment is not null then exists(select 1 from public.transport_payments p
     where p.id=p_payment and (p.customer_id=auth.uid() or (p.partner_id=auth.uid() and dz_private.has_role('partner'))))
    when p_inquiry is not null then dz_private.owns_inquiry(p_inquiry) or dz_private.assigned(p_inquiry)
    when p_event='quick_deal_reserved' then dz_private.has_role('partner')
    else p_event in ('status_changed','booking_cancellation','booking_commission') end))
 );
$$;
revoke execute on function dz_private.portal_notice_allowed(text,uuid,uuid,uuid) from public,anon;
grant execute on function dz_private.portal_notice_allowed(text,uuid,uuid,uuid) to authenticated;
drop policy admin_read on public.notifications;
alter policy own_notifications on public.notifications using (recipient_id=(select auth.uid())
 and dz_private.portal_notice_allowed(event,inquiry_id,payment_id,conversation_id));
create or replace function public.mark_notification_read(p_notification uuid)
returns void language sql security definer set search_path='' as $$
 update public.notifications set read_at=clock_timestamp()
 where id=p_notification and recipient_id=auth.uid() and read_at is null
  and dz_private.portal_notice_allowed(event,inquiry_id,payment_id,conversation_id)
$$;

create or replace function public.send_transport_message(p_conversation uuid,p_request uuid,p_body text)
returns void language plpgsql security definer set search_path='' as $$
declare recipient uuid; message uuid;
begin
 if not dz_private.can_chat(p_conversation) then raise exception 'Unavailable'; end if;
 select case when i.customer_id=auth.uid() then c.partner_id else i.customer_id end
 into recipient from public.transport_conversations c
 join public.transport_orders o on o.id=c.order_id
 join public.transport_inquiries i on i.id=o.inquiry_id
 where c.id=p_conversation for update of i;
 if not dz_private.can_chat(p_conversation) then raise exception 'Unavailable'; end if;
 insert into public.transport_messages(conversation_id,sender_id,request_id,body)
 values(p_conversation,auth.uid(),p_request,trim(p_body))
 on conflict(conversation_id,sender_id,request_id) do nothing returning id into message;
 if message is not null and recipient is not null then
  insert into public.notifications(recipient_id,event,conversation_id,message_id)
  values(recipient,'transport_message',p_conversation,message);
 end if;
end $$;

create function public.mark_portal_conversation_read(p_conversation uuid,p_message uuid)
returns void language sql security definer set search_path='' as $$
 update public.notifications n set read_at=clock_timestamp()
 from public.transport_messages m
 where m.id=p_message and m.conversation_id=p_conversation and dz_private.can_chat(p_conversation)
  and n.conversation_id=p_conversation and n.event='transport_message'
  and n.recipient_id=auth.uid() and n.read_at is null
  and (n.created_at<m.created_at or (n.created_at=m.created_at and (n.message_id is null or n.message_id<=m.id)))
$$;

create or replace function dz_private.inquiry_history() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or new.status is distinct from old.status then
  insert into public.transport_status_history(inquiry_id,status) values(new.id,new.status);
  if tg_op='INSERT' then
   insert into public.notifications(recipient_id,event,inquiry_id,target_state)
   select user_id,'inquiry_received',new.id,new.status::text from public.user_roles where role='admin' and approved;
  else
   if new.customer_id is not null and new.status<>'offer_sent' then
    insert into public.notifications(recipient_id,event,inquiry_id,target_state)
    values(new.customer_id,'status_changed',new.id,new.status::text);
   end if;
   insert into public.notifications(recipient_id,event,inquiry_id,target_state)
   select a.partner_id,'status_changed',new.id,new.status::text
   from public.transport_assignments a join public.transport_orders o on o.id=a.order_id
   join public.user_roles r on r.user_id=a.partner_id and r.role='partner' and r.approved
   where o.inquiry_id=new.id and a.partner_id is distinct from new.customer_id;
  end if;
 end if;
 return null;
end $$;

create or replace function dz_private.accept_offer_without_assignment(p_quote uuid,p_inquiry uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.transport_inquiries where id=p_inquiry and status='offer_sent' for update;
 if not found then raise exception 'Unavailable'; end if;
 update public.transport_quotes set status='accepted' where id=p_quote and inquiry_id=p_inquiry and
  opportunity_id is null and status='sent' and valid_until>=current_date;
 if not found then raise exception 'Unavailable'; end if;
 insert into public.transport_orders(inquiry_id,quote_id) values(p_inquiry,p_quote);
 update public.transport_inquiries set status='customer_accepted' where id=p_inquiry;
 insert into public.notifications(recipient_id,event,inquiry_id)
 select user_id,'offer_accepted',p_inquiry from public.user_roles where role='admin' and approved;
end $$;

create or replace function dz_private.booking_notice(p_order uuid,p_event text) returns void
language sql security definer set search_path='' as $$
 insert into public.notifications(recipient_id,event,inquiry_id)
 select u.id,p_event,o.inquiry_id from public.transport_orders o
 join public.transport_inquiries i on i.id=o.inquiry_id
 join public.transport_assignments a on a.order_id=o.id
 join auth.users u on u.id=a.partner_id or (p_event='booking_cancellation' and u.id=i.customer_id)
  or exists(select 1 from public.user_roles r where r.user_id=u.id and r.role='admin' and r.approved)
 where o.id=p_order and u.id is distinct from auth.uid()
$$;

create function dz_private.notify_portal_offer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'sent' or (tg_op='UPDATE' and old.status='sent') then return null; end if;
 if new.opportunity_id is not null and not exists(select 1 from public.transport_opportunities o
   where o.id=new.opportunity_id and o.marketplace) then return null; end if;
 insert into public.notifications(recipient_id,event,inquiry_id)
 select i.customer_id,'portal_offer',i.id from public.transport_inquiries i
 where i.id=new.inquiry_id and i.customer_id is not null;
 return null;
end $$;
create trigger notify_portal_offer after insert or update of status on public.transport_quotes
 for each row execute function dz_private.notify_portal_offer();

create function dz_private.notify_portal_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and new.partner_id is not distinct from old.partner_id then return null; end if;
 -- Initial assignment emits its status transition after inserting the assignment.
 -- Insertions for an already active order and partner replacements need their own event.
 if tg_op='INSERT' and exists(select from public.transport_orders o
  join public.transport_inquiries i on i.id=o.inquiry_id
  where o.id=new.order_id and i.status not in ('carrier_assigned','scheduled','picked_up','in_transit','delivered','completed'))
 then return null; end if;
 insert into public.notifications(recipient_id,event,inquiry_id)
 select new.partner_id,'portal_assignment',o.inquiry_id from public.transport_orders o where o.id=new.order_id;
 return null;
end $$;
create trigger notify_portal_assignment after insert or update of partner_id on public.transport_assignments
 for each row execute function dz_private.notify_portal_assignment();

create function dz_private.notify_portal_payment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.state,new.card_dispute,new.delivery_dispute) is not distinct from
  (old.state,old.card_dispute,old.delivery_dispute) then return null; end if;
 insert into public.notifications(recipient_id,event,inquiry_id,payment_id,target_state)
 select distinct recipient,'portal_payment',new.inquiry_id,new.id,
  case when new.card_dispute then 'card_dispute' when new.delivery_dispute then 'delivery_dispute' else new.state end
 from (
  select new.customer_id as recipient
  union all select new.partner_id where new.state in ('paid','refunded','partially_refunded')
  union all select user_id from public.user_roles where role='admin' and approved
   and (new.state in ('payment_failed','refund_pending') or new.card_dispute or new.delivery_dispute)
 ) recipients where recipient is not null;
 return null;
end $$;
create trigger notify_portal_payment after insert or update of state,card_dispute,delivery_dispute on public.transport_payments
 for each row execute function dz_private.notify_portal_payment();

create function public.portal_assignment_dates(p_orders uuid[])
returns table(order_id uuid,pickup_date text,delivery_date text)
language sql stable security definer set search_path='' as $$
 select o.id,coalesce(d.pickup_date::text,lower(q.pickup_window)::text,nullif(g.payload#>>'{schedule,pickupDate}','')),
  coalesce(d.delivery_date::text,lower(q.delivery_window)::text,nullif(g.payload#>>'{schedule,deliveryDate}',''))
 from public.transport_orders o
 left join dz_private.marketplace_load_details d on d.inquiry_id=o.inquiry_id
 left join dz_private.quick_deals q on q.inquiry_id=o.inquiry_id
 left join dz_private.guest_receipts g on g.inquiry_id=o.inquiry_id
 where cardinality(p_orders)<=100 and o.id=any(p_orders) and dz_private.assigned(o.inquiry_id)
$$;

create function public.portal_admin_work(p_kind text default 'all',p_reference text default '')
returns table(kind text,id uuid,reference text,updated_at timestamptz,status text)
language sql stable security definer set search_path='' as $$
 select work.kind,work.id,work.reference,work.updated_at,work.status from (
  select case when i.status='customer_accepted' then 'allocation' else 'incoming' end kind,i.id,
   i.reference::text as reference,i.updated_at,i.status::text as status,g.client_reference as guest_reference
  from public.transport_inquiries i left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where i.archived_at is null and i.status in ('new_inquiry','under_review','customer_accepted')
  union all
  select 'applications',a.id,a.id::text,coalesce(a.updated_at,a.created_at),a.state::text,null
  from public.partner_applications a where a.state='pending'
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

-- Reuse the current job lease. Email receives only an opaque destination, never message content.
create function public.portal_email_target(p_id uuid,p_lease uuid) returns text
language sql stable security definer set search_path='' as $$
 select case e.event when 'message' then 'chat-'||e.conversation_id::text when 'offer' then 'request-'||q.inquiry_id::text end
 from dz_private.email_alerts e left join public.transport_quotes q on q.id=e.quote_id
 where e.id=p_id and e.lease_id=p_lease and e.delivered_at is null
$$;
revoke execute on function public.portal_email_target(uuid,uuid) from public,anon,authenticated;
grant execute on function public.portal_email_target(uuid,uuid) to service_role;
revoke execute on function public.mark_portal_conversation_read(uuid,uuid),public.portal_assignment_dates(uuid[]),public.portal_admin_work(text,text)
 from public,anon,authenticated;
grant execute on function public.mark_portal_conversation_read(uuid,uuid),public.portal_assignment_dates(uuid[]),public.portal_admin_work(text,text)
 to authenticated;
revoke execute on function dz_private.notify_portal_offer(),dz_private.notify_portal_assignment(),dz_private.notify_portal_payment()
 from public,anon,authenticated;

commit;
