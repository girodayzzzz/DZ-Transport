begin;

alter table public.notifications add column quote_id uuid references public.transport_quotes(id) on delete set null;
alter table public.notifications drop constraint notifications_event_check,
 add constraint notifications_event_check check(event in ('inquiry_received','partner_applied','offer_prepared','offer_accepted',
 'status_changed','quick_deal_requested','quick_deal_reserved','transport_message','booking_cancellation','booking_commission',
 'portal_offer','portal_assignment','portal_payment','marketplace_question','marketplace_answer',
 'marketplace_bid_accepted','marketplace_bid_closed'));
create unique index notifications_quote_event on public.notifications(recipient_id,event,quote_id) where quote_id is not null;
create index notifications_recipient_history on public.notifications(recipient_id,created_at desc,id desc);

-- Preserve legacy rows and read states. Associate existing marketplace notices with their original bid where possible.
with matches as (
 select n.id,q.id as quote_id,count(*) over(partition by n.id) notice_matches,
  count(*) over(partition by q.id,n.recipient_id) quote_matches
 from public.notifications n
 join public.transport_quotes q on q.inquiry_id=n.inquiry_id and q.created_at=n.created_at
 join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace
 where n.event='portal_offer'
)
update public.notifications n set quote_id=m.quote_id from matches m
where n.id=m.id and m.notice_matches=1 and m.quote_matches=1;

create or replace function dz_private.notify_portal_offer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'sent' or (tg_op='UPDATE' and old.status='sent') then return null; end if;
 if new.opportunity_id is not null and not exists(
  select 1 from public.transport_opportunities o where o.id=new.opportunity_id and o.marketplace) then return null; end if;
 -- A direct selection creates an internal customer quote immediately before creating the order.
 if tg_op='INSERT' and new.opportunity_id is null and exists(
  select 1 from public.transport_inquiries i join public.transport_opportunities o on o.inquiry_id=i.id and o.marketplace
  join public.transport_quotes q on q.opportunity_id=o.id
  where i.id=new.inquiry_id and i.status='awaiting_carrier_offer' and q.status='sent'
 ) then return null; end if;
 insert into public.notifications(recipient_id,event,inquiry_id,quote_id)
 select i.customer_id,'portal_offer',i.id,new.id from public.transport_inquiries i
 where i.id=new.inquiry_id and i.customer_id is not null on conflict do nothing;
 return null;
end $$;

create function dz_private.notify_claimed_bids() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.notifications(recipient_id,event,inquiry_id,quote_id,created_at)
 select new.customer_id,'portal_offer',new.id,q.id,q.created_at
 from public.transport_quotes q join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace
 where q.inquiry_id=new.id and q.status<>'draft' on conflict do nothing;
 return null;
end $$;
create trigger notify_claimed_bids after update of customer_id on public.transport_inquiries for each row
 when (old.customer_id is null and new.customer_id is not null) execute function dz_private.notify_claimed_bids();

create function dz_private.notify_bid_outcome() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.transport_opportunities o where o.id=new.opportunity_id and o.marketplace) then return null; end if;
 insert into public.notifications(recipient_id,event,inquiry_id,quote_id,target_state)
 select o.partner_id,case when q.id=new.id then 'marketplace_bid_accepted' else 'marketplace_bid_closed' end,q.inquiry_id,q.id,
  case when q.id<>new.id then 'other_bid_accepted' end
 from public.transport_quotes q join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace
 where q.inquiry_id=new.inquiry_id and (q.id=new.id or q.status='sent') on conflict do nothing;
 return null;
end $$;
create trigger notify_bid_outcome after update of status on public.transport_quotes for each row
 when (old.status is distinct from new.status and new.status='accepted') execute function dz_private.notify_bid_outcome();

create function dz_private.notify_listing_closed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.notifications(recipient_id,event,inquiry_id,quote_id)
 select o.partner_id,'marketplace_bid_closed',o.inquiry_id,q.id
 from public.transport_opportunities o join public.transport_quotes q on q.opportunity_id=o.id
 where o.inquiry_id=case when tg_table_name='transport_inquiries' then (to_jsonb(new)->>'id')::uuid
                        else (to_jsonb(new)->>'inquiry_id')::uuid end
  and o.marketplace and q.status in ('sent','withdrawn') and q.valid_until>=current_date on conflict do nothing;
 return null;
end $$;
create trigger notify_inquiry_cancelled after update of status on public.transport_inquiries for each row
 when (old.status is distinct from new.status and new.status='cancelled') execute function dz_private.notify_listing_closed();
create trigger notify_listing_unpublished after update of published on dz_private.published_loads for each row
 when (old.published and not new.published) execute function dz_private.notify_listing_closed();
revoke execute on function dz_private.notify_claimed_bids(),dz_private.notify_bid_outcome(),dz_private.notify_listing_closed()
 from public,anon,authenticated;

create or replace function dz_private.portal_notice_allowed(p_event text,p_inquiry uuid,p_payment uuid,p_chat uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select dz_private.confirmed() and (
  (p_event='transport_message' and dz_private.can_chat(p_chat))
  or (p_event<>'transport_message' and dz_private.has_role('admin'))
  or (not exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin' and approved)
    and (case
    when p_payment is not null then exists(select 1 from public.transport_payments p
     where p.id=p_payment and (p.customer_id=auth.uid() or (p.partner_id=auth.uid() and dz_private.has_role('partner'))))
    when p_event='marketplace_answer' then dz_private.has_role('partner') and dz_private.marketplace_open(p_inquiry)
    when p_event in ('marketplace_bid_accepted','marketplace_bid_closed') then dz_private.has_role('partner') and exists(
     select 1 from public.transport_opportunities o join public.transport_quotes q on q.opportunity_id=o.id
     where o.inquiry_id=p_inquiry and o.partner_id=auth.uid() and o.marketplace)
    when p_inquiry is not null then dz_private.owns_inquiry(p_inquiry) or dz_private.assigned(p_inquiry)
    when p_event='quick_deal_reserved' then dz_private.has_role('partner')
    else p_event in ('status_changed','booking_cancellation','booking_commission') end))
 );
$$;

create function dz_private.marketplace_bid_state(p_inquiry uuid,p_status text,p_valid date) returns text
language sql stable set search_path='' as $$
 select case when p_status='sent' and exists(select from public.transport_orders o where o.inquiry_id=p_inquiry) then 'rejected'
  when p_status='sent' and (p_valid<current_date or exists(
   select from dz_private.marketplace_load_details d where d.inquiry_id=p_inquiry
    and d.pickup_date<(statement_timestamp() at time zone 'Europe/Ljubljana')::date)) then 'offerExpired'
  when p_status='sent' and exists(select from public.transport_inquiries i
   join dz_private.published_loads l on l.inquiry_id=i.id
   where i.id=p_inquiry and (i.status='cancelled' or i.archived_at is not null or not l.published)) then 'offerClosed'
  else p_status end
$$;
revoke execute on function dz_private.marketplace_bid_state(uuid,text,date) from public,anon,authenticated;

create function public.my_marketplace_bid_links(p_bids uuid[]) returns table(bid_id uuid,load_id uuid,bid_state text)
language sql stable security definer set search_path='' as $$
 select q.id,l.public_id,dz_private.marketplace_bid_state(o.inquiry_id,q.status,q.valid_until)
 from public.transport_quotes q join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace
 join dz_private.published_loads l on l.inquiry_id=o.inquiry_id
 where cardinality(p_bids)<=100 and q.id=any(p_bids) and o.partner_id=auth.uid() and dz_private.has_role('partner')
$$;

create function dz_private.marketplace_page_state(p_inquiry uuid,p_state text,p_published boolean,p_archived timestamptz,p_pickup date)
returns text language sql stable set search_path='' as $$
 select case
  when p_state<>'awaiting_carrier_offer' or dz_private.marketplace_open(p_inquiry) then p_state
  when not p_published or p_archived is not null then 'offerClosed'
  when p_pickup<(statement_timestamp() at time zone 'Europe/Ljubljana')::date then 'offerExpired'
  when exists(select from public.transport_payments pay where pay.inquiry_id=p_inquiry and not pay.superseded
   and pay.state in ('checkout_pending','payment_failed') and pay.expires_at>statement_timestamp()) then 'checkout_pending'
  else 'offerClosed' end
$$;
revoke execute on function dz_private.marketplace_page_state(uuid,text,boolean,timestamptz,date) from public,anon,authenticated;

create or replace function public.transport_request_page(p_reference text) returns jsonb
language sql stable security definer set search_path='' as $$
 with target as materialized (
  select i.id from public.transport_inquiries i
  where i.reference=case when p_reference ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then p_reference::uuid end
  union all
  select g.inquiry_id from dz_private.guest_receipts g
  where p_reference ~ '^DZT-[0-9]{8}-[A-Z0-9]{6}$' and g.client_reference=p_reference
 )
 select case when access.owner or access.carrier or access.manager then
  jsonb_build_object('id',i.id,'reference',i.reference,'receipt_reference',g.client_reference,'load_id',l.public_id,'state',case when l.public_id is null then i.status::text
    else dz_private.marketplace_page_state(i.id,i.status::text,l.published,i.archived_at,d.pickup_date) end,
   'origin',coalesce(nullif(g.payload->'pickup'->>'pickupAddress',''),i.origin),
   'destination',coalesce(nullif(g.payload->'delivery'->>'deliveryAddress',''),i.destination),
   'description',case when access.owner or access.manager then i.description end,
   'role',case when access.owner then 'customer' when access.carrier then 'carrier' else 'manager' end,
   'pickup_date',coalesce(d.pickup_date::text,g.payload#>>'{schedule,pickupDate}'),
   'delivery_date',coalesce(d.delivery_date::text,g.payload#>>'{schedule,deliveryDate}'),
   'agreed_schedule',coalesce(agreement.terms->>'schedule',terms.schedule),
   'order_id',o.id,'chat_id',c.id,'payment_id',pay.id)
  else jsonb_build_object('load_id',l.public_id) end
 from target join public.transport_inquiries i on i.id=target.id
 left join dz_private.published_loads l on l.inquiry_id=i.id
 left join dz_private.guest_receipts g on g.inquiry_id=i.id
 left join public.transport_orders o on o.inquiry_id=i.id
 left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
 left join dz_private.booking_agreements agreement on agreement.order_id=o.id
 left join dz_private.booking_offer_terms terms on terms.bid_id=o.quote_id or terms.customer_quote_id=o.quote_id
 left join public.transport_conversations c on c.order_id=o.id and c.closed_at is null and dz_private.can_chat(c.id)
 left join lateral (select p.id from public.transport_payments p where p.inquiry_id=i.id and not p.superseded
  and p.state in ('checkout_pending','payment_failed') and dz_private.owns_inquiry(i.id) order by p.created_at desc limit 1) pay on true
 cross join lateral (select dz_private.owns_inquiry(i.id) owner,dz_private.marketplace_confirmed_carrier(i.id) carrier,
  dz_private.has_role('admin') manager) access
 where access.owner or access.carrier or access.manager
  or (p_reference !~ '^DZT-' and dz_private.marketplace_open(i.id))
 limit 1
$$;

create or replace function public.marketplace_load_detail(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('category',l.category,'origin_country',l.origin_country,'destination_country',l.destination_country,
  'public_reference',l.public_id,'published_at',l.published_at,'test_data',l.test_data,'published',l.published,'state',dz_private.marketplace_page_state(i.id,i.status::text,l.published,i.archived_at,d.pickup_date),'pickup_place',l.pickup_place,'delivery_place',l.delivery_place,
  'pickup_city',d.pickup_city,'delivery_city',d.delivery_city,'pickup_postal',d.pickup_postal,'delivery_postal',d.delivery_postal,'description',case when access.full then d.summary end,'photos',case when access.full then d.photos end,
  'length_cm',d.length_cm,'width_cm',d.width_cm,'height_cm',d.height_cm,'weight_kg',d.weight_kg,
  'pickup_date',d.pickup_date,'delivery_date',d.delivery_date,'profile',p.public_id,
  'my_bid',case when dz_private.has_role('partner') then (select jsonb_build_object('id',q.id,'status',dz_private.marketplace_bid_state(i.id,q.status,q.valid_until),'amount_minor',q.amount_minor,
    'currency',q.currency,'valid_until',q.valid_until,'vat',q.vat_treatment,'schedule',t.schedule,'conditions',t.conditions)
    from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
    left join dz_private.booking_offer_terms t on t.bid_id=q.id
    where op.inquiry_id=i.id and op.partner_id=auth.uid() and op.marketplace) end,
  'can_ask',dz_private.marketplace_open(i.id) and dz_private.can_ask_load(i.id),
  'can_bid',dz_private.marketplace_open(i.id) and dz_private.has_role('partner') and i.customer_id is distinct from auth.uid()
    and not exists(select 1 from public.transport_opportunities op left join public.transport_quotes q on q.opportunity_id=op.id
      where op.inquiry_id=i.id and op.partner_id=auth.uid() and (not op.open or q.id is not null)))
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
 left join dz_private.marketplace_profiles p on p.user_id=i.customer_id and p.visible
 cross join lateral (select dz_private.marketplace_open(i.id) or dz_private.owns_inquiry(i.id)
  or dz_private.assigned(i.id) or dz_private.has_role('admin') as full) access
 where l.public_id=p_load and (access.full or (dz_private.has_role('partner') and exists(
  select 1 from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
  where op.inquiry_id=i.id and op.partner_id=auth.uid() and op.marketplace)));
$$;

create or replace function public.submit_marketplace_offer(p_load uuid,p_amount integer,p_currency text,p_vat text,
 p_valid date,p_plan text,p_schedule text,p_conditions text,p_insurance_kind text default null,p_insurance_pdf text default null) returns void
language plpgsql security definer set search_path='' as $$
declare inquiry uuid; opportunity uuid;
begin
 if not dz_private.has_role('partner') then raise exception 'Unavailable'; end if;
 if (p_insurance_pdf is null)<>(p_insurance_kind is null) or length(p_insurance_pdf)>2834000
 then raise exception 'Invalid insurance document'; end if;
 perform 1 from public.user_roles where user_id=auth.uid() and role='partner' and approved for share;
 if not found then raise exception 'Unavailable'; end if;
 select i.id into inquiry from dz_private.published_loads l
 join public.transport_inquiries i on i.id=l.inquiry_id
 where l.public_id=p_load and i.customer_id is distinct from auth.uid()
 for update of i;
 if not found then raise exception 'Unavailable'; end if;
 -- An exact retry of a committed bid is harmless, including after checkout closes the listing.
 if exists(select 1 from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
  join dz_private.booking_offer_terms t on t.bid_id=q.id
  left join dz_private.marketplace_insurance d on d.bid_id=q.id
  where op.inquiry_id=inquiry and op.partner_id=auth.uid() and op.marketplace
   and (q.amount_minor,q.currency,q.vat_treatment,q.valid_until,t.plan,t.schedule,t.conditions,d.kind,replace(encode(d.document,'base64'),chr(10),''))
    is not distinct from (p_amount,p_currency,p_vat,p_valid,p_plan,btrim(p_schedule),btrim(p_conditions),p_insurance_kind,replace(p_insurance_pdf,chr(10),'')))
 then return; end if;
 if not dz_private.marketplace_open(inquiry) then raise exception 'Unavailable'; end if;
 insert into public.transport_opportunities(inquiry_id,partner_id,summary,marketplace)
 values(inquiry,auth.uid(),'Marketplace',true)
 on conflict (inquiry_id,partner_id) do update set marketplace=true
 where public.transport_opportunities.open and not exists(
  select 1 from public.transport_quotes q where q.opportunity_id=public.transport_opportunities.id
 )
 returning id into opportunity;
 if opportunity is null then raise exception 'Unavailable'; end if;
 perform public.submit_booking_offer(opportunity,p_amount,p_currency,p_vat,p_valid,p_plan,p_schedule,p_conditions);
 if p_insurance_pdf is not null then
  insert into dz_private.marketplace_insurance(bid_id,kind,document)
  select id,p_insurance_kind,decode(p_insurance_pdf,'base64') from public.transport_quotes where opportunity_id=opportunity;
 end if;
end $$;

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
   where o.inquiry_id=new.id and a.partner_id is distinct from new.customer_id
    and not (new.status in ('carrier_assigned','scheduled') and exists(
     select from public.notifications n where n.event='marketplace_bid_accepted' and n.recipient_id=a.partner_id and n.inquiry_id=new.id));
  end if;
 end if;
 return null;
end $$;
create function public.portal_notification_feed(p_offset integer default 0,p_limit integer default 30) returns jsonb
language sql stable security definer set search_path='' as $$
 with visible as (
  select n.* from public.notifications n where n.recipient_id=auth.uid() and n.event<>'transport_message'
   and dz_private.portal_notice_allowed(n.event,n.inquiry_id,n.payment_id,n.conversation_id)
 ), page as (
  select n.id,n.event,n.read_at,n.created_at,n.inquiry_id,n.quote_id,n.payment_id,n.target_state,l.public_id as load_id,
   case when dz_private.owns_inquiry(n.inquiry_id) or dz_private.assigned(n.inquiry_id) then i.reference end as reference,
   coalesce(d.pickup_city,l.origin_country) as pickup,coalesce(d.delivery_city,l.destination_country) as delivery
  from (select * from visible order by created_at desc,id desc
   limit greatest(1,least(coalesce(p_limit,30),51)) offset greatest(coalesce(p_offset,0),0)) n
  left join public.transport_inquiries i on i.id=n.inquiry_id
  left join dz_private.published_loads l on l.inquiry_id=i.id
  left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
 )
 select jsonb_build_object('items',coalesce((select jsonb_agg(page order by created_at desc,id desc) from page),'[]'::jsonb),
  'unread',(select count(*) from visible where read_at is null))
$$;

create function public.mark_portal_notifications_read() returns void
language sql volatile security definer set search_path='' as $$
 update public.notifications n set read_at=clock_timestamp()
 where n.recipient_id=auth.uid() and n.read_at is null and n.event<>'transport_message'
  and dz_private.portal_notice_allowed(n.event,n.inquiry_id,n.payment_id,n.conversation_id)
$$;

-- The finder and dashboard use the same active listing rules. Saved routes only annotate results.
create function public.marketplace_card_listings(p_offset integer default 0)
returns table(load_id uuid,category text,origin_country text,destination_country text,test_data boolean,
 bid_status text,pickup_place text,delivery_place text,profile uuid,pickup_date date,delivery_date date,
 pickup_city text,delivery_city text,published_at timestamptz,length_cm numeric,width_cm numeric,height_cm numeric,
 weight_kg numeric,saved_match boolean)
language sql stable security definer set search_path='' as $$
 select a.load_id,a.category,a.origin_country,a.destination_country,a.test_data,a.bid_status,a.pickup_place,a.delivery_place,
  a.profile,a.pickup_date,a.delivery_date,a.pickup_city,a.delivery_city,a.published_at,d.length_cm,d.width_cm,d.height_cm,d.weight_kg,
  coalesce(s.carrier_id is not null and a.published_at>=now()-interval '7 days'
   and a.origin_country=s.filters[1] and a.destination_country=s.filters[2]
   and (s.filters[3]='' or s.filters[3]=a.category)
   and (s.pickup_by is null or a.pickup_date between current_date and s.pickup_by)
   and (s.pickup_places is null or a.pickup_place=any(s.pickup_places))
   and (s.delivery_places is null or a.delivery_place=any(s.delivery_places)),false)
 from public.marketplace_active_listings(p_offset) with ordinality a
 join dz_private.published_loads l on l.public_id=a.load_id
 left join dz_private.marketplace_load_details d on d.inquiry_id=l.inquiry_id
 left join dz_private.carrier_route_digests s on s.carrier_id=auth.uid()
 order by a.ordinality
$$;

revoke execute on function public.portal_notification_feed(integer,integer),public.mark_portal_notifications_read(),
 public.marketplace_card_listings(integer),public.my_marketplace_bid_links(uuid[]) from public,anon,authenticated;
grant execute on function public.portal_notification_feed(integer,integer),public.mark_portal_notifications_read(),
 public.marketplace_card_listings(integer),public.my_marketplace_bid_links(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;
