begin;

-- Accept the same countries as the inquiry form, including routes without map coordinates.
alter table dz_private.published_loads drop constraint published_loads_origin_country_check,
 drop constraint published_loads_destination_country_check,
 add constraint published_loads_origin_country_check check (origin_country = any(string_to_array(
  'AL AD AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK',' '))),
 add constraint published_loads_destination_country_check check (destination_country = any(string_to_array(
  'AL AD AT BA BE BG BY CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SK SM TR UA VA XK',' ')));

-- Also timestamp test publications for the portal. The digest still excludes them.
create or replace function dz_private.record_load_publication() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.published and (tg_op='INSERT' or not old.published or (old.test_data and not new.test_data)) then
  new.published_at:=now();
 end if;
 return new;
end $$;

-- The requested pickup day is inclusive. Listings without a pickup day have no automatic deadline.
create or replace function dz_private.is_public_load(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(
  select 1 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
  where l.inquiry_id=p_inquiry and l.published and i.archived_at is null and i.status='awaiting_carrier_offer'
   and dz_private.load_publication_allowed(i.id)
   and (exists(select 1 from dz_private.quick_deals q where q.inquiry_id=i.id and q.cancelled_at is null)
    or not exists(select 1 from dz_private.marketplace_load_details d where d.inquiry_id=i.id
     and d.pickup_date<(statement_timestamp() at time zone 'Europe/Ljubljana')::date))
 );
$$;

create or replace function dz_private.marketplace_open(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select dz_private.is_public_load(p_inquiry)
  and not exists(select 1 from public.transport_orders o where o.inquiry_id=p_inquiry)
  and not exists(
  select 1 from dz_private.quick_deals d where d.inquiry_id=p_inquiry and d.cancelled_at is null
 );
$$;

create function dz_private.marketplace_publication_candidate(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(select 1 from public.transport_inquiries i where i.id=p_inquiry and i.archived_at is null
  and i.status in ('new_inquiry','under_review','awaiting_carrier_offer')
  and not exists(select 1 from dz_private.quick_deals d where d.inquiry_id=i.id and d.cancelled_at is null)
  and not exists(select 1 from public.transport_payments p where p.inquiry_id=i.id and not p.superseded and p.state<>'expired')
  and not exists(select 1 from public.transport_orders o where o.inquiry_id=i.id));
$$;
revoke execute on function dz_private.marketplace_publication_candidate(uuid) from public,anon,authenticated;

create function public.approve_publish_marketplace_request(p_inquiry uuid,p_category text,p_origin text,p_destination text,
 p_test boolean,p_pickup text,p_delivery text,p_details jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare publication uuid;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable'; end if;
 perform 1 from public.transport_inquiries where id=p_inquiry for update;
 if not found or not dz_private.marketplace_publication_candidate(p_inquiry) then raise exception 'Unavailable'; end if;
 select public_id into publication from dz_private.published_loads where inquiry_id=p_inquiry and published;
 if found then return publication; end if;
 if p_test is null or nullif(btrim(p_details->>'summary'),'') is null
  or nullif(p_details->>'pickup_date','')::date<(statement_timestamp() at time zone 'Europe/Ljubljana')::date
 then raise exception 'Invalid publication details'; end if;
 -- One status change produces one entry in the existing history and notification triggers.
 update public.transport_inquiries set status='awaiting_carrier_offer'
 where id=p_inquiry and status in ('new_inquiry','under_review');
 return public.publish_marketplace_request(p_inquiry,p_category,p_origin,p_destination,p_test,true,p_pickup,p_delivery,p_details);
end $$;
revoke execute on function public.approve_publish_marketplace_request(uuid,text,text,text,boolean,text,text,jsonb)
 from public,anon,authenticated;
grant execute on function public.approve_publish_marketplace_request(uuid,text,text,text,boolean,text,text,jsonb) to authenticated;

-- Only reviewed publication data is returned. A guest inquiry has no customer ID yet.
create function public.marketplace_active_listings(p_offset integer default 0)
returns table(load_id uuid,category text,origin_country text,destination_country text,test_data boolean,
 bid_status text,pickup_place text,delivery_place text,profile uuid,pickup_date date,delivery_date date,
 pickup_city text,delivery_city text,published_at timestamptz)
language sql stable security definer set search_path='' as $$
 select l.public_id,l.category,l.origin_country,l.destination_country,l.test_data,q.status,l.pickup_place,l.delivery_place,
  p.public_id,d.pickup_date,d.delivery_date,d.pickup_city,d.delivery_city,l.published_at
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
 left join public.transport_opportunities op on op.inquiry_id=i.id and op.partner_id=auth.uid()
 left join public.transport_quotes q on q.opportunity_id=op.id
 left join dz_private.marketplace_profiles p on p.user_id=i.customer_id and p.visible
 where dz_private.has_role('partner') and i.customer_id is distinct from auth.uid() and dz_private.marketplace_open(i.id)
 order by coalesce(l.published_at,i.created_at) desc,l.public_id
 limit 100 offset greatest(p_offset,0)
$$;
revoke execute on function public.marketplace_active_listings(integer) from public,anon,authenticated;
grant execute on function public.marketplace_active_listings(integer) to authenticated;

create or replace function public.marketplace_loads(p_offset integer default 0)
returns table(load_id uuid,category text,origin_country text,destination_country text,test_data boolean,
 bid_status text,pickup_place text,delivery_place text,profile uuid)
language sql stable security definer set search_path='' as $$
 select m.load_id,m.category,m.origin_country,m.destination_country,m.test_data,m.bid_status,
  m.pickup_place,m.delivery_place,m.profile
 from public.marketplace_active_listings(p_offset) with ordinality m order by m.ordinality
$$;

create or replace function public.marketplace_load_detail(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('category',l.category,'origin_country',l.origin_country,'destination_country',l.destination_country,
  'published_at',l.published_at,'test_data',l.test_data,'published',l.published,'state',i.status,'pickup_place',l.pickup_place,'delivery_place',l.delivery_place,
  'pickup_city',d.pickup_city,'delivery_city',d.delivery_city,'pickup_postal',d.pickup_postal,'delivery_postal',d.delivery_postal,'description',d.summary,'photos',d.photos,
  'length_cm',d.length_cm,'width_cm',d.width_cm,'height_cm',d.height_cm,'weight_kg',d.weight_kg,
  'pickup_date',d.pickup_date,'delivery_date',d.delivery_date,'profile',p.public_id,
  'my_bid',case when dz_private.has_role('partner') then (select jsonb_build_object('id',q.id,'status',q.status)
    from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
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
 if not found or not dz_private.marketplace_open(inquiry) then raise exception 'Unavailable'; end if;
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

-- Enforce the same lifecycle for direct calls using an existing marketplace opportunity.
create function dz_private.guard_marketplace_bid() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.transport_opportunities o where o.id=new.opportunity_id and o.marketplace)
  and not dz_private.marketplace_open(new.inquiry_id) then raise exception 'Unavailable'; end if;
 return new;
end $$;
revoke execute on function dz_private.guard_marketplace_bid() from public,anon,authenticated;
create trigger guard_marketplace_bid before insert on public.transport_quotes
 for each row execute function dz_private.guard_marketplace_bid();

create or replace function public.v8_begin_checkout(p_kind text,p_target uuid,p_request uuid,p_input jsonb default '{}') returns uuid
language plpgsql security definer set search_path='' as $$
declare cfg dz_private.payment_settings; i public.transport_inquiries; q public.transport_quotes;
 d dz_private.quick_deals; p public.transport_payments; carrier uuid; plan_code text; fee_rate integer;
 gross integer; deal uuid; offer uuid; terms jsonb; fee integer;
begin
 select * into cfg from dz_private.payment_settings where enabled;
 if not found or not dz_private.confirmed() or p_request is null then raise exception 'Unavailable'; end if;
 terms:=jsonb_build_object('vat_included',cfg.commission_includes_vat,'vat_bps',cfg.commission_vat_bps,
  'stripe_fee_payer',cfg.stripe_fee_payer,'cancellation_fee_bps',cfg.cancellation_fee_bps,'test_assumption',true);
 if p_kind='quote' then
  select * into q from public.transport_quotes where id=p_target and opportunity_id is not null;
  select * into i from public.transport_inquiries where id=q.inquiry_id and customer_id=auth.uid() for update;
  if not found then raise exception 'Unavailable'; end if;
  select * into p from public.transport_payments where inquiry_id=i.id and state<>'expired' and not superseded;
  if found then
   if p.quote_id=q.id and p.state in ('checkout_pending','payment_failed') and p.expires_at>clock_timestamp() then return p.id; end if;
   raise exception 'Payment already reserved';
  end if;
  if exists(select 1 from public.transport_payments where id=p_request and inquiry_id=i.id
   and (state='expired' or superseded)) then p_request:=gen_random_uuid(); end if;
  select * into q from public.transport_quotes where id=p_target and status='sent' and valid_until>=current_date for share;
  if not found or q.currency<>'EUR' or i.status not in ('awaiting_carrier_offer','offer_prepared','offer_sent')
   or exists(select 1 from dz_private.quick_deals where inquiry_id=i.id and cancelled_at is null) then raise exception 'Unavailable'; end if;
  select o.partner_id into carrier from public.transport_opportunities o join public.user_roles r
    on r.user_id=o.partner_id and r.role='partner' and r.approved
    where o.id=q.opportunity_id and o.open and o.inquiry_id=i.id and o.partner_id<>auth.uid()
    and (not o.marketplace or i.status in ('offer_prepared','offer_sent') or dz_private.marketplace_open(i.id)) for share of r,o;
  if not found then raise exception 'Unavailable'; end if;
  plan_code:=dz_private.carrier_plan(carrier);
  fee_rate:=dz_private.fee_rate(plan_code);
  select coalesce(t.plan,plan_code),coalesce(t.rate,fee_rate) into plan_code,fee_rate
   from (select 1) base left join dz_private.booking_offer_terms t on t.bid_id=q.id;
  gross:=q.amount_minor;
  offer:=q.id;
 elsif p_kind='quick_deal' then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text,0));
  select * into p from public.transport_payments where id=p_request and customer_id=auth.uid() and kind=p_kind;
  if found then
   if p.state in ('checkout_pending','payment_failed') and p.expires_at>clock_timestamp() then return p.id; end if;
   raise exception 'Payment closed';
  end if;
  if not exists(select 1 from dz_private.quick_deal_settings where enabled) then raise exception 'Unavailable'; end if;
  if (select count(*) from public.transport_inquiries where customer_id=auth.uid()
   and created_at>clock_timestamp()-interval '1 hour')>=10 then raise exception 'Rate limit'; end if;
  gross:=(p_input->>'amount')::integer;
  if lower((p_input->>'pickup')::daterange)<current_date then raise exception 'Pickup date is in the past'; end if;
  insert into public.transport_inquiries(customer_id,contact_email,origin,destination,description,status)
  select auth.uid(),email,p_input->>'origin',p_input->>'destination',p_input->>'description','awaiting_carrier_offer'
  from auth.users where id=auth.uid()
  returning * into i;
  insert into dz_private.quick_deals(inquiry_id,cargo_category,pickup_region,delivery_region,pickup_window,
   delivery_window,vehicle_requirements,weight_kg,dimensions,carrier_minor,currency,vat_treatment,eligibility_requirements,expires_at)
  values(i.id,p_input->>'category',i.origin,i.destination,(p_input->>'pickup')::daterange,
   (p_input->>'delivery')::daterange,p_input->>'vehicle',(p_input->>'weight')::numeric,
   p_input->>'dimensions',gross,'EUR',p_input->>'vat',p_input->>'requirements',
   clock_timestamp()+make_interval(mins=>cfg.checkout_minutes,hours=>cfg.quick_deal_hours))
  returning id into deal;
 else raise exception 'Unavailable';
 end if;
 fee:=dz_private.payment_commission(gross,fee_rate,terms);
 insert into public.transport_payments(id,inquiry_id,quote_id,deal_id,customer_id,partner_id,kind,gross_minor,plan,rate,
  commission_minor,vat_minor,terms,expires_at)
 values(p_request,i.id,offer,deal,auth.uid(),carrier,p_kind,gross,plan_code,fee_rate,fee,
  dz_private.payment_vat(fee,terms),terms,clock_timestamp()+make_interval(mins=>cfg.checkout_minutes))
 returning * into p;
 insert into dz_private.payment_stripe(payment_id) values(p.id);
 perform dz_private.payment_enqueue(p.id,null,'checkout','checkout:'||p.id,jsonb_build_object('language',p_input->>'language'));
 perform dz_private.payment_log(p.id,'checkout_pending');
 return p.id;
end $$;

create function public.portal_admin_marketplace_work(p_kind text default 'all',p_reference text default '')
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

revoke execute on function public.portal_admin_marketplace_work(text,text) from public,anon,authenticated;
grant execute on function public.portal_admin_marketplace_work(text,text) to authenticated;
alter table public.notifications drop constraint notifications_event_check,
 add constraint notifications_event_check check (event in ('inquiry_received','partner_applied','offer_prepared','offer_accepted',
 'status_changed','quick_deal_requested','quick_deal_reserved','transport_message','booking_cancellation','booking_commission',
 'portal_offer','portal_assignment','portal_payment','marketplace_question','marketplace_answer'));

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
    when p_inquiry is not null then dz_private.owns_inquiry(p_inquiry) or dz_private.assigned(p_inquiry)
    when p_event='quick_deal_reserved' then dz_private.has_role('partner')
    else p_event in ('status_changed','booking_cancellation','booking_commission') end))
 );
$$;

create or replace function dz_private.can_ask_load(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select dz_private.has_role('partner') and not dz_private.owns_inquiry(p_inquiry) and (
  exists(select 1 from public.transport_opportunities o join public.transport_inquiries i on i.id=o.inquiry_id
   where o.inquiry_id=p_inquiry and o.partner_id=auth.uid() and o.open and not o.marketplace and i.archived_at is null
    and i.status='awaiting_carrier_offer')
  or exists(select 1 from dz_private.quick_deals d join public.list_quick_deals() eligible on eligible.id=d.id
   where d.inquiry_id=p_inquiry)
  or dz_private.is_public_load(p_inquiry)
 );
$$;

create or replace function public.ask_load_question(p_load uuid,p_public boolean,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare inquiry uuid;
begin
 if not dz_private.has_role('partner') then raise exception 'Unavailable'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,7));
 if p_public then
  select i.id into inquiry from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
  where l.public_id=p_load for share of i;
  if not dz_private.is_public_load(inquiry) then raise exception 'Unavailable'; end if;
 else
  inquiry:=p_load;
  if not dz_private.can_review_load(inquiry) or dz_private.is_public_load(inquiry) then raise exception 'Unavailable'; end if;
 end if;
 if inquiry is null or not dz_private.can_ask_load(inquiry)
 or exists(select 1 from dz_private.load_questions where author_id=auth.uid()
  and created_at>clock_timestamp()-interval '15 seconds')
 or (select count(*) from dz_private.load_questions where author_id=auth.uid()
  and created_at>clock_timestamp()-interval '1 hour')>=15 then raise exception 'Unavailable'; end if;
 if p_public and (not dz_private.marketplace_public_text_ok(inquiry,p_body) or p_body ~* '(@|https?://|www\.|\+?[0-9][0-9 ./()-]{6,}[0-9])') then
  raise exception 'Contact information is not permitted';
 end if;
 insert into dz_private.load_questions(inquiry_id,author_id,question,public_submission)
 values(inquiry,auth.uid(),trim(p_body),p_public);
end $$;

create or replace function public.answer_load_question(p_question uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
begin
 update dz_private.load_questions q set answer=trim(p_body),answer_public=false
 where q.id=p_question and not q.hidden
 and (dz_private.owns_inquiry(q.inquiry_id) or dz_private.has_role('admin'))
 and not (q.public_submission and (not dz_private.marketplace_public_text_ok(q.inquiry_id,p_body) or p_body ~* '(@|https?://|www\.|\+?[0-9][0-9 ./()-]{6,}[0-9])'));
 if not found then raise exception 'Unavailable'; end if;
end $$;
-- Reuse the moderated public Q&A, with an authenticated view of a carrier's own thread.
create function public.marketplace_listing_questions(p_load uuid)
returns table(id uuid,question text,answer text)
language sql stable security definer set search_path='' as $$
 select q.id,q.question,q.answer
 from dz_private.published_loads l join dz_private.load_questions q on q.inquiry_id=l.inquiry_id
 where l.public_id=p_load and q.public_submission and not q.hidden
 and (dz_private.owns_inquiry(l.inquiry_id) or (q.author_id=auth.uid() and dz_private.has_role('partner')
  and (dz_private.marketplace_open(l.inquiry_id) or dz_private.marketplace_confirmed_carrier(l.inquiry_id))))
 order by q.created_at desc,q.id limit 100
$$;
revoke execute on function public.marketplace_listing_questions(uuid) from public,anon,authenticated;
grant execute on function public.marketplace_listing_questions(uuid) to authenticated;

create function dz_private.notify_marketplace_question() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_id uuid; publication uuid;
begin
 if not new.public_submission or new.hidden or not dz_private.marketplace_open(new.inquiry_id) then return null; end if;
 select i.customer_id,l.public_id into owner_id,publication from public.transport_inquiries i
 join dz_private.published_loads l on l.inquiry_id=i.id where i.id=new.inquiry_id;
 if tg_op='INSERT' then
  insert into public.notifications(recipient_id,event,inquiry_id)
  select recipient,'marketplace_question',new.inquiry_id from (
   select owner_id recipient where owner_id is not null
   union all select user_id from public.user_roles where role='admin' and approved and owner_id is null
  ) recipients;
 elsif new.answer is not null and new.answer is distinct from old.answer then
  insert into public.notifications(recipient_id,event,inquiry_id,target_state)
  values(new.author_id,'marketplace_answer',new.inquiry_id,publication::text);
 end if;
 return null;
end $$;
revoke execute on function dz_private.notify_marketplace_question() from public,anon,authenticated;
create trigger notify_marketplace_question after insert or update of answer on dz_private.load_questions
 for each row execute function dz_private.notify_marketplace_question();

notify pgrst,'reload schema';
commit;
