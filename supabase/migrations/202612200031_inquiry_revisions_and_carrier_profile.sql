begin;

create table dz_private.inquiry_revisions (
 id uuid primary key default gen_random_uuid(),
 inquiry_id uuid not null references public.transport_inquiries on delete cascade,
 state text not null check (state in ('requested','submitted','approved','rejected','cancelled')),
 requested_fields text[] not null default '{}',
 request_note text,
 requested_by uuid references auth.users on delete set null,
 submitted_by uuid references auth.users on delete set null,
 decided_by uuid references auth.users on delete set null,
 decision_note text,
 prior_state public.transport_status,
 previous_payload jsonb,
 proposed_payload jsonb,
 created_at timestamptz not null default clock_timestamp(),
 submitted_at timestamptz,
 decided_at timestamptz
);
create unique index inquiry_one_open_revision on dz_private.inquiry_revisions(inquiry_id)
 where state in ('requested','submitted');
create index inquiry_revisions_lookup on dz_private.inquiry_revisions(inquiry_id,created_at desc);
create table dz_private.inquiry_revision_bids (
 revision_id uuid references dz_private.inquiry_revisions on delete cascade,
 bid_id uuid references public.transport_quotes on delete cascade,
 original_quote jsonb not null,
 original_terms jsonb,
 reoffered_at timestamptz,
 reopened_at timestamptz,
 primary key(revision_id,bid_id)
);
create unique index inquiry_revision_one_bid_to_renew on dz_private.inquiry_revision_bids(bid_id)
 where reoffered_at is null;
alter table dz_private.inquiry_revisions enable row level security;
alter table dz_private.inquiry_revision_bids enable row level security;
revoke all on dz_private.inquiry_revisions,dz_private.inquiry_revision_bids from public,anon,authenticated;

alter table dz_private.guest_receipts add column original_payload jsonb;
-- Preserve exact replays of the original intake even after a correction is approved.
create or replace function dz_private.ingest_structured_inquiry(p_ref text,p_network text,p_email text,p_origin text,p_destination text,p_category text,p_payload jsonb,p_customer uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid; receipt uuid; original jsonb; item jsonb; owner uuid; from_account boolean;
begin
 if p_ref is null or p_network is null or p_payload is null or octet_length(p_payload::text)>60000 then
  raise exception 'Invalid request';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_ref,1));
 if p_customer is not null and not exists(select 1 from auth.users where id=p_customer and email_confirmed_at is not null)
 then raise exception 'Unavailable'; end if;
 select coalesce(g.original_payload,g.payload),i.reference,i.customer_id,g.account_submission into original,receipt,owner,from_account from dz_private.guest_receipts g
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

create function dz_private.inquiry_revision_eligible(i public.transport_inquiries) returns boolean
language sql stable set search_path='' as $$
 select i.archived_at is null and i.status in ('new_inquiry','under_review','awaiting_carrier_offer')
  and exists(select from dz_private.guest_receipts g where g.inquiry_id=i.id)
  and not exists(select from dz_private.quick_deals d where d.inquiry_id=i.id)
  and not exists(select from public.transport_orders o where o.inquiry_id=i.id)
  and not exists(select from public.transport_payments p where p.inquiry_id=i.id)
  and not exists(select from public.transport_quotes q where q.inquiry_id=i.id
   and (q.status='accepted' or (q.status in ('draft','sent') and q.opportunity_id is null)));
$$;

alter table public.notifications drop constraint notifications_event_check,
 add constraint notifications_event_check check(event in ('inquiry_received','partner_applied','offer_prepared','offer_accepted',
 'status_changed','quick_deal_requested','quick_deal_reserved','transport_message','booking_cancellation','booking_commission',
 'portal_offer','portal_assignment','portal_payment','marketplace_question','marketplace_answer','marketplace_bid_accepted',
 'marketplace_bid_closed','inquiry_revision_requested','inquiry_revision_submitted','inquiry_revision_approved',
 'inquiry_revision_rejected','inquiry_revision_reopened','inquiry_revision_offer'));

create function public.transport_inquiry_revision(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('reference',i.reference,'receipt_reference',g.client_reference,
  'can_edit',dz_private.owns_inquiry(i.id) and dz_private.inquiry_revision_eligible(i) and coalesce(r.state,'')<>'submitted',
  'can_request',dz_private.has_role('admin') and dz_private.inquiry_revision_eligible(i) and coalesce(r.state,'') not in ('requested','submitted'),
  'current',case when dz_private.owns_inquiry(i.id) then g.payload end,
  'version',(select id from dz_private.inquiry_revisions where inquiry_id=i.id and state='approved' order by decided_at desc,id desc limit 1),
  'latest',case when r.id is not null then jsonb_build_object('id',r.id,'state',r.state,'fields',r.requested_fields,
     'request_note',r.request_note,'decision_note',r.decision_note,'submitted_at',r.submitted_at,
     'proposal',r.proposed_payload,'previous',case when dz_private.has_role('admin') then r.previous_payload end) end,
  'history',coalesce((select jsonb_agg(history order by history.created_at desc) from (
   select state,created_at,submitted_at,decided_at,requested_fields,request_note,decision_note
   from dz_private.inquiry_revisions where inquiry_id=i.id order by created_at desc limit 10
  ) history),'[]'::jsonb))
 from public.transport_inquiries i join dz_private.guest_receipts g on g.inquiry_id=i.id
 left join lateral (select * from dz_private.inquiry_revisions where inquiry_id=i.id
   order by created_at desc,id desc limit 1) r on true
 where i.id=p_inquiry and (dz_private.owns_inquiry(i.id) or dz_private.has_role('admin'))
$$;

create function public.request_inquiry_revision(p_inquiry uuid,p_fields text[],p_note text) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.transport_inquiries; r dz_private.inquiry_revisions;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 if cardinality(coalesce(p_fields,'{}')) not between 1 and 4 or array_position(p_fields,null) is not null
  or not p_fields<@array['cargo','route','schedule','requirements']
  or nullif(btrim(p_note),'') is null or length(btrim(p_note))>1200 then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 select * into i from public.transport_inquiries where id=p_inquiry for update;
 if not found or not dz_private.inquiry_revision_eligible(i) then raise exception 'Unavailable' using errcode='42501'; end if;
 select * into r from dz_private.inquiry_revisions where inquiry_id=i.id and state in ('requested','submitted');
 if found then
  if r.state='requested' and r.requested_fields=p_fields and r.request_note=btrim(p_note) then return r.id; end if;
  raise exception 'Revision already open' using errcode='55000';
 end if;
 insert into dz_private.inquiry_revisions(inquiry_id,state,requested_fields,request_note,requested_by)
 values(i.id,'requested',p_fields,btrim(p_note),auth.uid()) returning * into r;
 if i.customer_id is not null then
  insert into public.notifications(recipient_id,event,inquiry_id) values(i.customer_id,'inquiry_revision_requested',i.id);
 end if;
 return r.id;
end $$;

-- Existing claim links remain the secure guest entry point. Notify the new owner once the claim is complete.
create function dz_private.notice_claimed_revision() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select from dz_private.inquiry_revisions where inquiry_id=new.id and state='requested') then
  insert into public.notifications(recipient_id,event,inquiry_id) values(new.customer_id,'inquiry_revision_requested',new.id);
 end if;
 return null;
end $$;
create trigger notice_claimed_revision after update of customer_id on public.transport_inquiries for each row
 when(old.customer_id is null and new.customer_id is not null) execute function dz_private.notice_claimed_revision();

-- Only the existing intake worker calls this after validating the form and the confirmed Supabase session.
create function public.submit_inquiry_revision(p_inquiry uuid,p_customer uuid,p_payload jsonb,p_version uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.transport_inquiries; r dz_private.inquiry_revisions; saved jsonb; proposal jsonb;
begin
 select * into i from public.transport_inquiries where id=p_inquiry and customer_id=p_customer for update;
 if not found or not exists(select from auth.users where id=p_customer and email_confirmed_at is not null)
  then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_version is distinct from (select id from dz_private.inquiry_revisions where inquiry_id=i.id and state='approved'
  order by decided_at desc,id desc limit 1) then raise exception 'Inquiry revision is out of date' using errcode='55000'; end if;
 if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text)>60000 then
  raise exception 'Invalid revision' using errcode='22023';
 end if;
 select payload into saved from dz_private.guest_receipts where inquiry_id=i.id;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 -- The original contact, consent, language and reference are retained.
 proposal:=saved || jsonb_build_object('transportCategory',p_payload->'transportCategory','pickup',p_payload->'pickup',
  'delivery',p_payload->'delivery','cargo',p_payload->'cargo','schedule',p_payload->'schedule');
 proposal:=jsonb_set(proposal,'{additionalRequirements}',coalesce(saved->'additionalRequirements','{}') ||
  jsonb_build_object('manualAssessment',p_payload#>'{additionalRequirements,manualAssessment}'));
 select * into r from dz_private.inquiry_revisions where inquiry_id=i.id and state in ('requested','submitted');
 if r.state='submitted' then
  if r.proposed_payload=proposal then return i.reference; end if;
  raise exception 'Revision already submitted' using errcode='55000';
 end if;
 if not dz_private.inquiry_revision_eligible(i) then raise exception 'Unavailable' using errcode='42501'; end if;
 if proposal=saved then raise exception 'Nothing changed' using errcode='22023'; end if;
 -- Under review closes marketplace, offer preparation and checkout, using the same inquiry lock as those paths.
 update public.transport_inquiries set status='under_review' where id=i.id;
 if r.id is null then
  insert into dz_private.inquiry_revisions(inquiry_id,state,submitted_by,submitted_at,prior_state,previous_payload,proposed_payload)
  values(i.id,'submitted',p_customer,clock_timestamp(),i.status,saved,proposal);
 else
  update dz_private.inquiry_revisions set state='submitted',submitted_by=p_customer,submitted_at=clock_timestamp(),
   prior_state=i.status,previous_payload=saved,proposed_payload=proposal where id=r.id;
 end if;
 insert into public.notifications(recipient_id,event,inquiry_id)
 select user_id,'inquiry_revision_submitted',i.id from public.user_roles where role='admin' and approved
  and user_id<>p_customer;
 return i.reference;
end $$;

create function dz_private.keep_submitted_inquiry_under_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status is not distinct from old.status then return new; end if;
 if new.status='cancelled' then
  update dz_private.inquiry_revisions set state='cancelled',decided_at=clock_timestamp(),decided_by=auth.uid()
  where inquiry_id=old.id and state in ('requested','submitted');
 elsif exists(select from dz_private.inquiry_revisions where inquiry_id=old.id and state='submitted') then
  raise exception 'Resolve the submitted revision first' using errcode='55000';
 end if;
 return new;
end $$;
create trigger keep_submitted_inquiry_under_review before update of status on public.transport_inquiries
 for each row execute function dz_private.keep_submitted_inquiry_under_review();

create function public.decide_inquiry_revision(p_revision uuid,p_approve boolean,p_note text default '') returns void
language plpgsql security definer set search_path='' as $$
declare i public.transport_inquiries; r dz_private.inquiry_revisions; proposal jsonb;
begin
 if not dz_private.has_role('admin') or p_approve is null then raise exception 'Unavailable' using errcode='42501'; end if;
 if length(coalesce(btrim(p_note),''))>1200 or (not p_approve and nullif(btrim(p_note),'') is null)
  then raise exception 'Decision note required' using errcode='22023'; end if;
 select ti.* into i from public.transport_inquiries ti join dz_private.inquiry_revisions ir on ir.inquiry_id=ti.id
 where ir.id=p_revision for update of ti;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 select * into strict r from dz_private.inquiry_revisions where id=p_revision;
 if r.state=(case when p_approve then 'approved' else 'rejected' end) then return; end if;
 if not dz_private.inquiry_revision_eligible(i) or (r.state<>'submitted' and (p_approve or r.state<>'requested'))
  then raise exception 'Unavailable' using errcode='42501'; end if;
 update dz_private.inquiry_revisions set state=case when p_approve then 'approved' else 'rejected' end,
  decided_at=clock_timestamp(),decided_by=auth.uid(),decision_note=nullif(btrim(p_note),'') where id=r.id;
 if p_approve then
  proposal:=r.proposed_payload;
  update dz_private.guest_receipts set original_payload=coalesce(original_payload,payload),payload=proposal where inquiry_id=i.id;
  update public.transport_inquiries set
   origin=left(concat_ws(' · ',proposal#>>'{pickup,pickupCity}',proposal#>>'{pickup,pickupPostal}',proposal#>>'{pickup,pickupCountry}'),250),
   destination=left(concat_ws(' · ',proposal#>>'{delivery,deliveryCity}',proposal#>>'{delivery,deliveryPostal}',proposal#>>'{delivery,deliveryCountry}'),250),
   description=proposal->>'transportCategory' where id=i.id;
  delete from public.inquiry_items where inquiry_id=i.id;
  insert into public.inquiry_items(inquiry_id,description,quantity)
   select i.id,proposal->>'transportCategory',(item->>'quantity')::integer
   from jsonb_array_elements(coalesce(proposal#>'{cargo,items}','[]')) item;
  insert into dz_private.inquiry_revision_bids(revision_id,bid_id,original_quote,original_terms)
   select r.id,q.id,to_jsonb(q),to_jsonb(t) from public.transport_quotes q
   join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace
   left join dz_private.booking_offer_terms t on t.bid_id=q.id
   where q.inquiry_id=i.id and q.status='sent'
   and not exists(select from dz_private.inquiry_revision_bids b where b.bid_id=q.id and b.reoffered_at is null);
  update public.transport_quotes set status='withdrawn' where inquiry_id=i.id and status='sent';
  update dz_private.published_loads set published=false where inquiry_id=i.id and published;
 elsif r.prior_state is not null then
  update public.transport_inquiries set status=r.prior_state where id=i.id;
 end if;
 if i.customer_id is not null then
  insert into public.notifications(recipient_id,event,inquiry_id)
  values(i.customer_id,case when p_approve then 'inquiry_revision_approved' else 'inquiry_revision_rejected' end,i.id);
 end if;
end $$;

create function dz_private.notice_revised_publication() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 with reopened as (
  update dz_private.inquiry_revision_bids b set reopened_at=clock_timestamp()
  from public.transport_quotes q where b.bid_id=q.id and q.inquiry_id=new.inquiry_id
   and b.reoffered_at is null and b.reopened_at is null returning b.bid_id
 )
 insert into public.notifications(recipient_id,event,inquiry_id)
 select distinct op.partner_id,'inquiry_revision_reopened',new.inquiry_id from reopened
 join public.transport_quotes q on q.id=reopened.bid_id
 join public.transport_opportunities op on op.id=q.opportunity_id;
 return null;
end $$;
create trigger notice_revised_publication after update of published on dz_private.published_loads
 for each row when(not old.published and new.published) execute function dz_private.notice_revised_publication();

create function dz_private.carrier_offer_name(p_user uuid) returns text
language sql stable set search_path='' as $$
 select coalesce(nullif(btrim(c.name),''),nullif(btrim(p.business_name),''),nullif(btrim(p.display_name),''))
 from auth.users u left join public.profiles p on p.id=u.id left join public.companies c on c.owner_id=u.id
 where u.id=p_user
$$;

create function dz_private.carrier_offer_profile_complete(p_user uuid) returns boolean
language sql stable set search_path='' as $$
 select exists(
  select from auth.users u left join public.profiles p on p.id=u.id
  where u.id=p_user and u.email_confirmed_at is not null
   and dz_private.carrier_offer_name(p_user) is not null
   and regexp_replace(coalesce(nullif(btrim(p.contact_phone),''),u.phone,''),'[ ()-]','','g') ~ '^\+?[1-9][0-9]{6,14}$'
 )
$$;

create function dz_private.carrier_offer_profile_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select dz_private.has_role('partner') and dz_private.carrier_offer_profile_complete(auth.uid())
$$;

create function public.manager_carrier_offer_profiles(p_users uuid[])
returns table(partner_id uuid,profile_complete boolean)
language sql stable security definer set search_path='' as $$
 select distinct a.applicant_id,dz_private.carrier_offer_profile_complete(a.applicant_id)
 from public.partner_applications a
 where cardinality(p_users)<=100 and a.applicant_id=any(p_users) and dz_private.has_role('admin')
$$;

create function public.carrier_offer_profile_ready() returns boolean
language sql stable security definer set search_path='' as $$
 select dz_private.carrier_offer_profile_ready()
$$;

-- Cover both booking and direct quote callers. The marketplace retains its exact-retry fast path.
alter function public.submit_carrier_quote(uuid,integer,text,text,date,text) rename to submit_carrier_quote_prior;
revoke execute on function public.submit_carrier_quote_prior(uuid,integer,text,text,date,text) from public,anon,authenticated;
create function public.submit_carrier_quote(p_opportunity uuid,p_amount integer,p_currency text,p_vat text,p_valid date,p_plan text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.carrier_offer_profile_ready() then raise exception 'Carrier profile required' using errcode='42501'; end if;
 perform public.submit_carrier_quote_prior(p_opportunity,p_amount,p_currency,p_vat,p_valid,p_plan);
end $$;

create or replace function public.submit_booking_offer(p_opportunity uuid,p_amount integer,p_currency text,p_vat text,p_valid date,
 p_plan text,p_schedule text,p_conditions text) returns void
language plpgsql security definer set search_path='' as $$
declare carrier_name text;
begin
 perform 1 from public.user_roles where user_id=auth.uid() and role='partner' and approved for share;
 if not found then raise exception 'Unavailable'; end if;
 carrier_name:=dz_private.carrier_offer_name(auth.uid());
 if carrier_name is null then raise exception 'Carrier profile required'; end if;
 if public.v8_available() and (p_currency is distinct from 'EUR' or p_amount not between 50 and 99999999) then
  raise exception 'Unsupported checkout amount or currency';
 end if;
 perform public.submit_carrier_quote(p_opportunity,p_amount,p_currency,p_vat,p_valid,p_plan);
 insert into dz_private.booking_offer_terms(bid_id,carrier_id,carrier_name,schedule,conditions,plan,rate)
 select id,auth.uid(),carrier_name,btrim(p_schedule),btrim(p_conditions),p_plan,dz_private.fee_rate(p_plan)
 from public.transport_quotes where opportunity_id=p_opportunity;
end $$;

create function public.marketplace_revision_can_reoffer(p_load uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select b.revision_id
 from dz_private.published_loads l join public.transport_opportunities op on op.inquiry_id=l.inquiry_id and op.marketplace and op.open
  join public.transport_quotes q on q.opportunity_id=op.id and q.status='withdrawn'
  join dz_private.inquiry_revision_bids b on b.bid_id=q.id and b.reoffered_at is null
  where l.public_id=p_load and op.partner_id=auth.uid() and dz_private.has_role('partner') and dz_private.marketplace_open(l.inquiry_id)
$$;

create function public.renew_marketplace_offer(p_load uuid,p_revision uuid,p_amount integer,p_currency text,p_vat text,
 p_valid date,p_plan text,p_schedule text,p_conditions text,p_insurance_kind text default null,p_insurance_pdf text default null)
returns void language plpgsql security definer set search_path='' as $$
declare i public.transport_inquiries; bid uuid; mark dz_private.inquiry_revision_bids; carrier_name text; had_notice boolean;
begin
 if not dz_private.has_role('partner') then raise exception 'Unavailable' using errcode='42501'; end if;
 select ti.* into i from public.transport_inquiries ti join dz_private.published_loads l on l.inquiry_id=ti.id
 where l.public_id=p_load and ti.customer_id is distinct from auth.uid() for update of ti;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 select b.* into mark from dz_private.inquiry_revision_bids b
 join public.transport_quotes q on q.id=b.bid_id and q.inquiry_id=i.id
 join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace and op.partner_id=auth.uid()
 where b.revision_id=p_revision;
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 bid:=mark.bid_id;
 if mark.reoffered_at is not null then
  if exists(select from public.transport_quotes q join dz_private.booking_offer_terms t on t.bid_id=q.id
   left join dz_private.marketplace_insurance d on d.bid_id=q.id where q.id=bid
   and (q.amount_minor,q.currency,q.vat_treatment,q.valid_until,t.plan,t.schedule,t.conditions,d.kind,replace(encode(d.document,'base64'),chr(10),''))
    is not distinct from (p_amount,p_currency,p_vat,p_valid,p_plan,btrim(p_schedule),btrim(p_conditions),p_insurance_kind,replace(p_insurance_pdf,chr(10),'')))
   then return; end if;
  raise exception 'Offer renewed' using errcode='55000';
 end if;
 perform 1 from public.user_roles where user_id=auth.uid() and role='partner' and approved for share;
 if not found or not dz_private.carrier_offer_profile_ready() or p_valid is null or p_valid<current_date
  or p_plan is distinct from dz_private.carrier_plan(auth.uid()) or not dz_private.marketplace_open(i.id)
  or (p_insurance_pdf is null)<>(p_insurance_kind is null) or length(p_insurance_pdf)>2834000
  or (public.v8_available() and (p_currency is distinct from 'EUR' or p_amount not between 50 and 99999999))
  then raise exception 'Unavailable' using errcode='42501'; end if;
 carrier_name:=dz_private.carrier_offer_name(auth.uid());
 if carrier_name is null then raise exception 'Carrier profile required' using errcode='42501'; end if;
 select exists(select from public.notifications where quote_id=bid and event='portal_offer') into had_notice;
 update public.transport_quotes q set amount_minor=p_amount,currency=p_currency,vat_treatment=p_vat,
  valid_until=p_valid,status='sent' where q.id=bid and q.status='withdrawn'
  and exists(select from public.transport_opportunities op where op.id=q.opportunity_id and op.open);
 if not found then raise exception 'Unavailable' using errcode='42501'; end if;
 insert into dz_private.booking_offer_terms(bid_id,carrier_id,carrier_name,schedule,conditions,plan,rate)
 values(bid,auth.uid(),carrier_name,btrim(p_schedule),btrim(p_conditions),p_plan,dz_private.fee_rate(p_plan))
 on conflict(bid_id) do update set carrier_name=excluded.carrier_name,schedule=excluded.schedule,
  conditions=excluded.conditions,plan=excluded.plan,rate=excluded.rate,customer_quote_id=null;
 update dz_private.quote_fee_terms set plan=p_plan where quote_id=bid;
 delete from dz_private.marketplace_insurance where bid_id=bid;
 if p_insurance_pdf is not null then
  insert into dz_private.marketplace_insurance(bid_id,kind,document) values(bid,p_insurance_kind,decode(p_insurance_pdf,'base64'));
 end if;
 update dz_private.inquiry_revision_bids set reoffered_at=clock_timestamp() where revision_id=p_revision and bid_id=bid;
 if i.customer_id is not null and had_notice then
  insert into public.notifications(recipient_id,event,inquiry_id,target_state)
  values(i.customer_id,'inquiry_revision_offer',i.id,bid::text);
 end if;
end $$;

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
    when p_event in ('marketplace_bid_accepted','marketplace_bid_closed','inquiry_revision_reopened') then dz_private.has_role('partner') and exists(
     select 1 from public.transport_opportunities o join public.transport_quotes q on q.opportunity_id=o.id
     where o.inquiry_id=p_inquiry and o.partner_id=auth.uid() and o.marketplace)
    when p_inquiry is not null then dz_private.owns_inquiry(p_inquiry) or dz_private.assigned(p_inquiry)
    when p_event='quick_deal_reserved' then dz_private.has_role('partner')
    else p_event in ('status_changed','booking_cancellation','booking_commission') end))
 );
$$;

revoke execute on function dz_private.inquiry_revision_eligible(public.transport_inquiries),
 dz_private.notice_claimed_revision(),dz_private.notice_revised_publication(),dz_private.keep_submitted_inquiry_under_review(),
 dz_private.carrier_offer_profile_ready(),dz_private.carrier_offer_name(uuid),dz_private.carrier_offer_profile_complete(uuid) from public,anon,authenticated,service_role;
revoke execute on function public.transport_inquiry_revision(uuid),public.request_inquiry_revision(uuid,text[],text),
 public.decide_inquiry_revision(uuid,boolean,text),public.manager_carrier_offer_profiles(uuid[]),public.carrier_offer_profile_ready(),public.marketplace_revision_can_reoffer(uuid),
 public.renew_marketplace_offer(uuid,uuid,integer,text,text,date,text,text,text,text,text),
 public.submit_carrier_quote(uuid,integer,text,text,date,text),public.submit_inquiry_revision(uuid,uuid,jsonb,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.transport_inquiry_revision(uuid),public.request_inquiry_revision(uuid,text[],text),
 public.decide_inquiry_revision(uuid,boolean,text),public.manager_carrier_offer_profiles(uuid[]),public.carrier_offer_profile_ready(),public.marketplace_revision_can_reoffer(uuid),
 public.renew_marketplace_offer(uuid,uuid,integer,text,text,date,text,text,text,text,text),
 public.submit_carrier_quote(uuid,integer,text,text,date,text) to authenticated;
grant execute on function public.submit_inquiry_revision(uuid,uuid,jsonb,uuid) to service_role;
notify pgrst,'reload schema';
commit;
