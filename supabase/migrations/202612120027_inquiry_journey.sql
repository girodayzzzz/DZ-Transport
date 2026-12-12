begin;

-- Keep the validated private payload for both entry paths without making account submissions claimable.
alter table dz_private.guest_receipts add column account_submission boolean not null default false;

create function dz_private.ingest_structured_inquiry(p_ref text,p_network text,p_email text,p_origin text,p_destination text,p_category text,p_payload jsonb,p_customer uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; receipt uuid; original jsonb; item jsonb; owner uuid; from_account boolean;
begin
 if p_ref is null or p_network is null or p_payload is null or octet_length(p_payload::text)>60000 then
  raise exception 'Invalid request';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ref,1));
 if p_customer is not null and not exists(select 1 from auth.users where id=p_customer and email_confirmed_at is not null)
 then raise exception 'Unavailable'; end if;
 select g.payload,i.reference,i.customer_id,g.account_submission into original,receipt,owner,from_account from dz_private.guest_receipts g
 join public.transport_inquiries i on i.id=g.inquiry_id where g.client_reference=p_ref;
 if found then
  if original=p_payload and from_account=(p_customer is not null) and (p_customer is null or owner=p_customer) then return receipt; end if;
  raise exception 'Reference conflict';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_network,2));
 if (select count(*) from dz_private.guest_receipts
     where network_key=p_network and created_at>now()-interval '1 hour')>=8 then
  raise exception 'Rate limit' using errcode='P0002';
 end if;
 insert into public.transport_inquiries(customer_id,contact_email,origin,destination,description)
 values(p_customer,p_email,p_origin,p_destination,p_category) returning id,reference into saved,receipt;
 insert into dz_private.guest_receipts(client_reference,inquiry_id,network_key,payload,account_submission)
 values(p_ref,saved,p_network,p_payload,p_customer is not null);
 for item in select value from jsonb_array_elements(coalesce(p_payload->'cargo'->'items','[]'::jsonb)) loop
  insert into public.inquiry_items(inquiry_id,description,quantity)
  values(saved,coalesce(nullif(item->>'description',''),p_category),(item->>'quantity')::integer);
 end loop;
 return receipt;
end $$;
revoke execute on function dz_private.ingest_structured_inquiry(text,text,text,text,text,text,jsonb,uuid)
 from public,anon,authenticated,service_role;

create or replace function public.ingest_guest_inquiry(p_ref text,p_network text,p_email text,p_origin text,
 p_destination text,p_category text,p_payload jsonb) returns uuid
language sql security definer set search_path='' as $$
 select dz_private.ingest_structured_inquiry(p_ref,p_network,p_email,p_origin,p_destination,p_category,p_payload,null)
$$;

create function public.ingest_account_inquiry(p_ref text,p_network text,p_email text,p_origin text,
 p_destination text,p_category text,p_payload jsonb,p_customer uuid) returns uuid
language sql security definer set search_path='' as $$
 select dz_private.ingest_structured_inquiry(p_ref,p_network,p_email,p_origin,p_destination,p_category,p_payload,p_customer)
 where p_customer is not null
$$;
revoke execute on function public.ingest_account_inquiry(text,text,text,text,text,text,jsonb,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.ingest_account_inquiry(text,text,text,text,text,text,jsonb,uuid) to service_role;

create or replace function dz_private.guest_claim_eligible(inquiry public.transport_inquiries) returns boolean
language sql stable set search_path='' as $$
 select inquiry.customer_id is null and inquiry.archived_at is null
  and not exists(select 1 from dz_private.guest_receipts where inquiry_id=inquiry.id and account_submission)
  and nullif(btrim(inquiry.contact_email),'') is not null
  and inquiry.status in ('new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent')
  and not exists(select 1 from public.transport_quotes q where q.inquiry_id=inquiry.id and q.status='accepted')
  and not exists(select 1 from public.transport_orders o where o.inquiry_id=inquiry.id)
  and not exists(select 1 from dz_private.quick_deals d where d.inquiry_id=inquiry.id)
  and not exists(select 1 from public.transport_payments p where p.inquiry_id=inquiry.id);
$$;

-- Reserve the public listing while the selected quote is in checkout.
create or replace function dz_private.marketplace_open(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select dz_private.is_public_load(p_inquiry)
  and not exists(select 1 from public.transport_orders o where o.inquiry_id=p_inquiry)
  and not exists(select 1 from dz_private.quick_deals d where d.inquiry_id=p_inquiry and d.cancelled_at is null)
  and not exists(select 1 from public.transport_payments p where p.inquiry_id=p_inquiry
   and p.kind='quote' and not p.superseded and p.state in ('checkout_pending','payment_failed')
   and p.expires_at>statement_timestamp())
$$;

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
  jsonb_build_object('id',i.id,'reference',i.reference,'receipt_reference',g.client_reference,'load_id',l.public_id,'state',i.status,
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
  'public_reference',l.public_id,'published_at',l.published_at,'test_data',l.test_data,'published',l.published,'state',i.status,'pickup_place',l.pickup_place,'delivery_place',l.delivery_place,
  'pickup_city',d.pickup_city,'delivery_city',d.delivery_city,'pickup_postal',d.pickup_postal,'delivery_postal',d.delivery_postal,'description',d.summary,'photos',d.photos,
  'length_cm',d.length_cm,'width_cm',d.width_cm,'height_cm',d.height_cm,'weight_kg',d.weight_kg,
  'pickup_date',d.pickup_date,'delivery_date',d.delivery_date,'profile',p.public_id,
  'my_bid',case when dz_private.has_role('partner') then (select jsonb_build_object('id',q.id,'status',q.status,'amount_minor',q.amount_minor,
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
 where l.public_id=p_load and (dz_private.marketplace_open(i.id)
  or dz_private.owns_inquiry(i.id) or dz_private.assigned(i.id) or dz_private.has_role('admin'));
$$;

create or replace function public.marketplace_request_access(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('reference',i.reference,'owner',dz_private.owns_inquiry(i.id),'order_id',o.id,'chat_id',c.id,
  'can_cancel',dz_private.owns_inquiry(i.id) and o.id is null and i.archived_at is null
   and i.status in ('new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent')
   and not exists(select 1 from dz_private.quick_deals q where q.inquiry_id=i.id and q.cancelled_at is null)
   and not exists(select 1 from public.transport_payments pay where pay.inquiry_id=i.id
    and pay.state<>'expired' and not pay.superseded),
  'pending_payment',case when dz_private.owns_inquiry(i.id) then
   (select pay.id from public.transport_payments pay where pay.inquiry_id=i.id and not pay.superseded
    and pay.state in ('checkout_pending','payment_failed')) end,
  'pickup_address',coalesce(nullif(g.payload->'pickup'->>'pickupAddress',''),i.origin),
  'delivery_address',coalesce(nullif(g.payload->'delivery'->>'deliveryAddress',''),i.destination),
  'description',case when dz_private.owns_inquiry(i.id) or dz_private.has_role('admin') then i.description end)
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join public.transport_orders o on o.inquiry_id=i.id
 left join public.transport_conversations c on c.order_id=o.id and c.closed_at is null and dz_private.can_chat(c.id)
 left join dz_private.guest_receipts g on g.inquiry_id=i.id
 where l.public_id=p_load and (dz_private.owns_inquiry(i.id) or dz_private.marketplace_confirmed_carrier(i.id)
  or dz_private.has_role('admin'));
$$;

-- A separate claim function lets the current dispatcher run while Cloudflare is being upgraded.
alter table dz_private.email_alerts
 add column inquiry_id uuid references public.transport_inquiries(id) on delete cascade,
 add column registration_id uuid references auth.users(id) on delete cascade,
 drop constraint email_alerts_event_check,
 drop constraint email_alerts_check,
 add constraint email_alerts_event_check check(event in
  ('offer','message','inquiry_received','registration_confirmed','first_marketplace_offer','route_nudge')),
 add constraint email_alerts_target_check check(
  (event='offer' and quote_id is not null and conversation_id is null and inquiry_id is null and registration_id is null)
  or (event='message' and quote_id is null and conversation_id is not null and inquiry_id is null and registration_id is null)
  or (event in ('inquiry_received','first_marketplace_offer','route_nudge') and inquiry_id is not null
   and quote_id is null and conversation_id is null and registration_id is null)
  or (event='registration_confirmed' and registration_id is not null and inquiry_id is null
   and quote_id is null and conversation_id is null)
 );
create unique index email_alerts_journey_inquiry on dz_private.email_alerts(event,inquiry_id,recipient_id)
 where inquiry_id is not null;
create unique index email_alerts_journey_registration on dz_private.email_alerts(registration_id,recipient_id)
 where registration_id is not null;
create index email_alerts_journey_pending on dz_private.email_alerts(next_attempt_at,id)
 where event not in ('offer','message') and delivered_at is null and attempts<8;

-- Preserve the first-offer deduplication key for marketplace alerts already issued by the older queue.
insert into dz_private.email_alerts(recipient_id,event,inquiry_id,created_at,delivered_at)
select e.recipient_id,'first_marketplace_offer',q.inquiry_id,min(e.created_at),now()
from dz_private.email_alerts e join public.transport_quotes q on q.id=e.quote_id
join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace
where e.event='offer'
group by e.recipient_id,q.inquiry_id
on conflict do nothing;

create function dz_private.has_valid_marketplace_offer(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(
  select 1 from public.transport_quotes q
  join public.transport_opportunities o on o.id=q.opportunity_id and o.marketplace and o.open
  join public.user_roles r on r.user_id=o.partner_id and r.role='partner' and r.approved
  join auth.users u on u.id=o.partner_id and u.email_confirmed_at is not null
  where q.inquiry_id=p_inquiry and q.status='sent' and q.valid_until>=current_date
 )
$$;
revoke execute on function dz_private.has_valid_marketplace_offer(uuid) from public,anon,authenticated;

create or replace function dz_private.queue_offer_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'sent' or new.valid_until<current_date or (tg_op='UPDATE' and old.status='sent') then return new; end if;
 if new.opportunity_id is null then
  insert into dz_private.email_alerts(recipient_id,event,quote_id)
  select i.customer_id,'offer',new.id from public.transport_inquiries i
  where i.id=new.inquiry_id and i.customer_id is not null on conflict(quote_id) do nothing;
 elsif dz_private.marketplace_open(new.inquiry_id) and dz_private.has_valid_marketplace_offer(new.inquiry_id) then
  insert into dz_private.email_alerts(recipient_id,event,inquiry_id)
  select i.customer_id,'first_marketplace_offer',i.id from public.transport_inquiries i
  where i.id=new.inquiry_id and i.customer_id is not null on conflict do nothing;
 end if;
 return new;
end $$;

create function dz_private.queue_inquiry_journey_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' and new.status='new_inquiry' then
  insert into dz_private.email_alerts(recipient_id,event,inquiry_id)
  select user_id,'inquiry_received',new.id from public.user_roles where role='admin' and approved
  on conflict do nothing;
 elsif tg_op='UPDATE' and old.customer_id is null and new.customer_id is not null
  and dz_private.marketplace_open(new.id) and dz_private.has_valid_marketplace_offer(new.id) then
  insert into dz_private.email_alerts(recipient_id,event,inquiry_id)
  values(new.customer_id,'first_marketplace_offer',new.id) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger queue_inquiry_journey_email after insert or update of customer_id on public.transport_inquiries
 for each row execute function dz_private.queue_inquiry_journey_email();

create function dz_private.queue_confirmed_registration_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.email_confirmed_at is not null and new.email is not null
  and (tg_op='INSERT' or old.email_confirmed_at is null) then
  insert into dz_private.email_alerts(recipient_id,event,registration_id)
  select user_id,'registration_confirmed',new.id from public.user_roles
  where role='admin' and approved on conflict do nothing;
 end if;
 return new;
end $$;
create trigger queue_confirmed_registration_email after insert or update of email_confirmed_at on auth.users
 for each row execute function dz_private.queue_confirmed_registration_email();
revoke execute on function dz_private.queue_inquiry_journey_email(),dz_private.queue_confirmed_registration_email()
 from public,anon,authenticated;

create function dz_private.route_nudge_matches(p_inquiry uuid,p_carrier uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(
  select 1 from dz_private.carrier_route_digests s
  join public.user_roles r on r.user_id=s.carrier_id and r.role='partner' and r.approved
  join auth.users u on u.id=s.carrier_id and u.email_confirmed_at is not null and u.email is not null
  join dz_private.published_loads l on l.inquiry_id=p_inquiry and l.published and not l.test_data
  join public.transport_inquiries i on i.id=l.inquiry_id and i.customer_id is distinct from s.carrier_id
  left join dz_private.marketplace_load_details d on d.inquiry_id=l.inquiry_id
  where s.carrier_id=p_carrier and s.enabled
   and l.origin_country=s.filters[1] and l.destination_country=s.filters[2]
   and (s.filters[3]='' or l.category=s.filters[3])
   and (s.pickup_by is null or d.pickup_date between current_date and s.pickup_by)
   and (s.pickup_places is null or l.pickup_place=any(s.pickup_places))
   and (s.delivery_places is null or l.delivery_place=any(s.delivery_places))
 )
$$;
revoke execute on function dz_private.route_nudge_matches(uuid,uuid) from public,anon,authenticated;

create function public.manager_route_nudge(p_inquiry uuid,p_send boolean default false) returns integer
language plpgsql security definer set search_path='' as $$
declare matched integer;
begin
 if not dz_private.has_role('admin') or p_send is null then raise exception 'Unavailable'; end if;
 if p_send then
  perform 1 from public.transport_inquiries where id=p_inquiry for update;
 end if;
 if not dz_private.marketplace_open(p_inquiry) or dz_private.has_valid_marketplace_offer(p_inquiry) then return 0; end if;
 if p_send then
  insert into dz_private.email_alerts(recipient_id,event,inquiry_id)
  select s.carrier_id,'route_nudge',p_inquiry from dz_private.carrier_route_digests s
  where s.enabled and dz_private.route_nudge_matches(p_inquiry,s.carrier_id) on conflict do nothing;
  get diagnostics matched=row_count;
 else
  select count(*) into matched from dz_private.carrier_route_digests s
  where s.enabled and dz_private.route_nudge_matches(p_inquiry,s.carrier_id)
   and not exists(select 1 from dz_private.email_alerts e
    where e.event='route_nudge' and e.inquiry_id=p_inquiry and e.recipient_id=s.carrier_id);
 end if;
 return matched;
end $$;
revoke execute on function public.manager_route_nudge(uuid,boolean) from public,anon,authenticated;
grant execute on function public.manager_route_nudge(uuid,boolean) to authenticated;

create function public.claim_transport_journey_email() returns table(
 id uuid,lease_id uuid,event text,email text,reference uuid,inquiry_id uuid,registration_id uuid,load_id uuid,language text
)
language sql volatile security definer set search_path='' as $$
 with candidate as (
  select e.id,u.email,i.reference,e.inquiry_id,e.registration_id,l.public_id,
   case when g.payload->>'language' in ('sl','en','de') then g.payload->>'language' else 'sl' end language
  from dz_private.email_alerts e
  join auth.users u on u.id=e.recipient_id and u.email_confirmed_at is not null and u.email is not null
  left join public.transport_inquiries i on i.id=e.inquiry_id
  left join dz_private.published_loads l on l.inquiry_id=i.id
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  where e.event not in ('offer','message') and e.delivered_at is null and e.attempts<8
   and e.next_attempt_at<=now() and e.created_at>=now()-interval '23 hours'
   and (case e.event
    when 'inquiry_received' then i.archived_at is null and exists(
     select 1 from public.user_roles r where r.user_id=e.recipient_id and r.role='admin' and r.approved)
    when 'registration_confirmed' then exists(
     select 1 from public.user_roles r where r.user_id=e.recipient_id and r.role='admin' and r.approved)
    when 'first_marketplace_offer' then i.customer_id=e.recipient_id and dz_private.marketplace_open(i.id)
     and dz_private.has_valid_marketplace_offer(i.id)
    when 'route_nudge' then dz_private.marketplace_open(i.id) and not dz_private.has_valid_marketplace_offer(i.id)
     and dz_private.route_nudge_matches(i.id,e.recipient_id)
    else false end)
  order by e.next_attempt_at,e.id limit 1 for update of e skip locked
 )
 update dz_private.email_alerts e
 set lease_id=gen_random_uuid(),attempts=e.attempts+1,next_attempt_at=now()+interval '15 minutes'
 from candidate where e.id=candidate.id
 returning e.id,e.lease_id,e.event,candidate.email,candidate.reference,candidate.inquiry_id,candidate.registration_id,candidate.public_id,candidate.language
$$;
revoke execute on function public.claim_transport_journey_email() from public,anon,authenticated;
grant execute on function public.claim_transport_journey_email() to service_role;

create function public.manager_confirmed_registration(p_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',u.id,'email',u.email,'confirmed_at',u.email_confirmed_at)
 from auth.users u where u.id=p_id and u.email_confirmed_at is not null and dz_private.has_role('admin')
$$;

alter table dz_private.published_loads add column first_published_at timestamptz;
update dz_private.published_loads set first_published_at=published_at where published_at is not null and not test_data;
create or replace function dz_private.record_load_publication() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.published and (tg_op='INSERT' or not old.published or (old.test_data and not new.test_data)) then
  new.published_at:=now();
 end if;
 if new.published and not new.test_data and new.first_published_at is null then
  new.first_published_at:=new.published_at;
 end if;
 return new;
end $$;

create function public.manager_inquiry_metrics(p_days integer) returns jsonb
language sql stable security definer set search_path='' as $$
 with cohort as (
  select i.id,i.created_at,l.first_published_at,
   (select min(q.created_at) from public.transport_quotes q join public.transport_opportunities o
    on o.id=q.opportunity_id and o.marketplace where q.inquiry_id=i.id and q.status<>'draft') first_offer,
   exists(select 1 from public.transport_orders o where o.inquiry_id=i.id) accepted
  from public.transport_inquiries i left join dz_private.published_loads l on l.inquiry_id=i.id and not l.test_data
  where dz_private.has_role('admin') and p_days in (7,30,90)
   and i.created_at>=statement_timestamp()-make_interval(days=>p_days)
   and not exists(select 1 from dz_private.quick_deals d where d.inquiry_id=i.id)
 )
 select jsonb_build_object('submitted',count(*),'published_sample',count(first_published_at),'offer_sample',count(first_offer),
  'publish_hours',avg(extract(epoch from first_published_at-created_at)/3600),
  'offer_hours',avg(extract(epoch from first_offer-created_at)/3600),
  'accepted_share',avg(accepted::integer))
 from cohort having dz_private.has_role('admin') and p_days in (7,30,90)
$$;

create function public.manager_publication_times(p_inquiries uuid[]) returns table(inquiry_id uuid,published_at timestamptz)
language sql stable security definer set search_path='' as $$
 select l.inquiry_id,l.published_at from dz_private.published_loads l
 where dz_private.has_role('admin') and cardinality(p_inquiries)<=50 and l.inquiry_id=any(p_inquiries)
$$;
revoke execute on function public.manager_confirmed_registration(uuid),public.manager_inquiry_metrics(integer),
 public.manager_publication_times(uuid[]) from public,anon,authenticated;
grant execute on function public.manager_confirmed_registration(uuid),public.manager_inquiry_metrics(integer),
 public.manager_publication_times(uuid[]) to authenticated;


create or replace function public.claim_transport_email() returns table(
 id uuid,lease_id uuid,event text,email text,portal text
)
language sql volatile security definer set search_path='' as $$
 with expired as (
  delete from dz_private.email_alerts e where e.event in ('offer','message') and e.created_at<now()-interval '23 hours'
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

create or replace function public.claim_carrier_route_digest() returns table(
 id uuid,lease_id uuid,email text,origin_country text,destination_country text
)
language sql volatile security definer set search_path='' as $$
 with candidate as (
  select s.carrier_id,u.email from dz_private.carrier_route_digests s
  join auth.users u on u.id=s.carrier_id and u.email_confirmed_at is not null and u.email is not null
  join public.user_roles r on r.user_id=s.carrier_id and r.role='partner' and r.approved
  where s.enabled and s.next_attempt_at<=now() and (s.delivered_at is null or s.delivered_at<=now()-interval '24 hours')
  and exists (
   select 1 from dz_private.published_loads l
   join public.transport_inquiries i on i.id=l.inquiry_id and i.customer_id is distinct from s.carrier_id
   left join dz_private.marketplace_load_details d on d.inquiry_id=l.inquiry_id
   where l.published and not l.test_data and l.published_at>s.after_publication
    and l.published_at<=case when s.cutoff>now()-interval '2 hours' then s.cutoff else now() end
    and l.origin_country=s.filters[1] and l.destination_country=s.filters[2]
    and (s.filters[3]='' or l.category=s.filters[3])
    and (s.pickup_by is null or d.pickup_date between current_date and s.pickup_by)
    and (s.pickup_places is null or l.pickup_place=any(s.pickup_places))
    and (s.delivery_places is null or l.delivery_place=any(s.delivery_places))
    and dz_private.marketplace_open(l.inquiry_id)
    and not exists(select 1 from dz_private.email_alerts e where e.event='route_nudge'
     and e.inquiry_id=l.inquiry_id and e.recipient_id=s.carrier_id
     and (e.delivered_at is not null or (e.attempts<8 and e.created_at>=now()-interval '23 hours')))
  )
  order by s.next_attempt_at,s.carrier_id limit 1 for update of s skip locked
 )
 update dz_private.carrier_route_digests s set job_id=case when s.cutoff>now()-interval '2 hours' then s.job_id else gen_random_uuid() end,
  lease_id=gen_random_uuid(),cutoff=case when s.cutoff>now()-interval '2 hours' then s.cutoff else now() end,next_attempt_at=now()+interval '30 minutes'
 from candidate c where c.carrier_id=s.carrier_id
 returning s.job_id,s.lease_id,c.email,s.filters[1],s.filters[2]
$$;

notify pgrst,'reload schema';
commit;
