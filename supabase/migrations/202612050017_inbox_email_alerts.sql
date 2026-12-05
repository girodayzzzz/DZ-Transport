begin;

create function public.transport_inbox_latest(p_conversations uuid[])
returns table(conversation_id uuid,body text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select c.id,m.body,m.created_at
 from public.transport_conversations c
 join lateral (
  select msg.body,msg.created_at from public.transport_messages msg
  where msg.conversation_id=c.id order by msg.created_at desc,msg.id desc limit 1
 ) m on true
 where cardinality(p_conversations)<=100 and c.id=any(p_conversations)
$$;
revoke execute on function public.transport_inbox_latest(uuid[]) from public,anon,authenticated;
grant execute on function public.transport_inbox_latest(uuid[]) to authenticated;

create table dz_private.email_alerts (
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 event text not null check(event in ('offer','message')),
 quote_id uuid unique references public.transport_quotes(id) on delete cascade,
 conversation_id uuid references public.transport_conversations(id) on delete cascade,
 created_at timestamptz not null default now(),
 next_attempt_at timestamptz not null default now(),
 lease_id uuid,
 attempts integer not null default 0,
 delivered_at timestamptz,
 check((event='offer' and quote_id is not null and conversation_id is null)
    or (event='message' and quote_id is null and conversation_id is not null))
);
create index email_alerts_created on dz_private.email_alerts(created_at);
create index email_alerts_pending on dz_private.email_alerts(next_attempt_at) where delivered_at is null;
create index email_alerts_conversation on dz_private.email_alerts(recipient_id,conversation_id,created_at desc) where conversation_id is not null;
alter table dz_private.email_alerts enable row level security;
revoke all on dz_private.email_alerts from public,anon,authenticated,service_role;

create function dz_private.queue_offer_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'sent' or (tg_op='UPDATE' and old.status='sent') then return new; end if;
 if new.opportunity_id is not null and not exists(
  select 1 from public.transport_opportunities o where o.id=new.opportunity_id and o.marketplace
 ) then return new; end if;
 insert into dz_private.email_alerts(recipient_id,event,quote_id)
 select i.customer_id,'offer',new.id from public.transport_inquiries i
 where i.id=new.inquiry_id and i.customer_id is not null
 on conflict(quote_id) do nothing;
 return new;
end $$;
create trigger queue_offer_email after insert or update of status on public.transport_quotes
 for each row execute function dz_private.queue_offer_email();

create function dz_private.queue_message_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.event='transport_message' and not exists(
  select 1 from dz_private.email_alerts e where e.recipient_id=new.recipient_id and e.conversation_id=new.conversation_id
   and e.created_at>now()-interval '30 minutes'
 ) then
  insert into dz_private.email_alerts(recipient_id,event,conversation_id,next_attempt_at)
  values(new.recipient_id,'message',new.conversation_id,now()+interval '5 minutes');
 end if;
 return new;
end $$;
create trigger queue_message_email after insert on public.notifications
 for each row execute function dz_private.queue_message_email();
revoke execute on function dz_private.queue_offer_email(),dz_private.queue_message_email() from public,anon,authenticated;

create function public.claim_transport_email() returns table(
 id uuid,lease_id uuid,event text,email text,portal text
)
language sql volatile security definer set search_path='' as $$
 with expired as (
  delete from dz_private.email_alerts e where e.created_at<now()-interval '23 hours'
 ), candidate as (
  select e.id,u.email,case when i.customer_id=e.recipient_id or e.event='offer' then 'customer' else 'carrier' end portal
  from dz_private.email_alerts e
  join auth.users u on u.id=e.recipient_id and u.email_confirmed_at is not null and u.email is not null
  left join public.transport_quotes q on q.id=e.quote_id
  left join public.transport_conversations c on c.id=e.conversation_id
  left join public.transport_orders o on o.id=c.order_id
  left join public.transport_assignments a on a.id=c.assignment_id
  left join public.transport_inquiries i on i.id=coalesce(o.inquiry_id,q.inquiry_id)
  where e.delivered_at is null and e.attempts<8 and e.next_attempt_at<=now() and e.created_at>=now()-interval '23 hours'
  and i.archived_at is null and (
   (e.event='offer' and i.customer_id=e.recipient_id and q.status='sent' and q.valid_until>=current_date
    and i.status in ('awaiting_carrier_offer','offer_sent'))
   or (e.event='message' and c.closed_at is null and a.partner_id=c.partner_id
    and not exists(select 1 from public.user_roles r where r.user_id=e.recipient_id and r.role='admin' and r.approved)
    and (i.customer_id=e.recipient_id or (c.partner_id=e.recipient_id and exists(
     select 1 from public.user_roles r where r.user_id=e.recipient_id and r.role='partner' and r.approved)))
    and exists(select 1 from public.notifications n where n.recipient_id=e.recipient_id
     and n.conversation_id=c.id and n.event='transport_message' and n.read_at is null and n.created_at>=e.created_at))
  )
  order by e.next_attempt_at,e.id limit 1 for update of e skip locked
 )
 update dz_private.email_alerts e
 set lease_id=gen_random_uuid(),attempts=e.attempts+1,next_attempt_at=now()+interval '15 minutes'
 from candidate where e.id=candidate.id
 returning e.id,e.lease_id,e.event,candidate.email,candidate.portal
$$;

create function public.finish_transport_email(p_id uuid,p_lease uuid,p_sent boolean) returns void
language sql volatile security definer set search_path='' as $$
 update dz_private.email_alerts
 set lease_id=null,delivered_at=case when p_sent then now() else null end
 where id=p_id and lease_id=p_lease and delivered_at is null
$$;
revoke execute on function public.claim_transport_email(),public.finish_transport_email(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.claim_transport_email(),public.finish_transport_email(uuid,uuid,boolean) to service_role;

commit;
