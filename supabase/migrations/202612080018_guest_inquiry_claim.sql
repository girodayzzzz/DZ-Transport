begin;

create table dz_private.guest_inquiry_claims (
 inquiry_id uuid primary key references dz_private.guest_receipts(inquiry_id) on delete cascade,
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz not null,
 expires_at timestamptz not null,
 window_started_at timestamptz not null,
 window_count integer not null check (window_count between 1 and 3),
 used_at timestamptz,
 manual_offer_id uuid references public.transport_quotes(id) on delete set null
);
create table dz_private.guest_claim_networks (
 hour timestamptz not null,
 network_key text not null check (network_key ~ '^[0-9a-f]{64}$'),
 attempts integer not null,
 primary key (hour,network_key)
);
alter table dz_private.guest_inquiry_claims enable row level security;
alter table dz_private.guest_claim_networks enable row level security;
revoke all on dz_private.guest_inquiry_claims,dz_private.guest_claim_networks from public,anon,authenticated,service_role;

create function dz_private.guest_claim_eligible(inquiry public.transport_inquiries) returns boolean
language sql stable set search_path='' as $$
 select inquiry.customer_id is null and inquiry.archived_at is null
  and nullif(btrim(inquiry.contact_email),'') is not null
  and inquiry.status in ('new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent')
  and not exists(select 1 from public.transport_quotes q where q.inquiry_id=inquiry.id and q.status='accepted')
  and not exists(select 1 from public.transport_orders o where o.inquiry_id=inquiry.id)
  and not exists(select 1 from dz_private.quick_deals d where d.inquiry_id=inquiry.id)
  and not exists(select 1 from public.transport_payments p where p.inquiry_id=inquiry.id);
$$;
revoke execute on function dz_private.guest_claim_eligible(public.transport_inquiries) from public,anon,authenticated,service_role;

create function public.issue_guest_inquiry_claim(p_reference text,p_email text,p_hash text,p_network text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare inquiry public.transport_inquiries; claim dz_private.guest_inquiry_claims; moment timestamptz;
 language_code text; window_start timestamptz; window_count integer;
begin
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_email is null
  or p_reference is null or p_reference !~ '^DZT-[0-9]{8}-[A-Z0-9]{6}$' then return null; end if;
 if p_network is not null then
  if p_network !~ '^[0-9a-f]{64}$' then return null; end if;
  moment:=date_trunc('hour',clock_timestamp());
  delete from dz_private.guest_claim_networks where hour<moment-interval '1 day';
  insert into dz_private.guest_claim_networks as n(hour,network_key,attempts) values(moment,p_network,1)
  on conflict(hour,network_key) do update set attempts=n.attempts+1 where n.attempts<8;
  if not found then return null; end if;
 end if;
 select i.* into inquiry from dz_private.guest_receipts g
 join public.transport_inquiries i on i.id=g.inquiry_id
 where g.client_reference=p_reference and lower(btrim(i.contact_email))=lower(btrim(p_email))
  and lower(btrim(g.payload#>>'{contact,email}'))=lower(btrim(p_email))
 for update of i;
 if not found or not dz_private.guest_claim_eligible(inquiry) then return null; end if;
 select * into claim from dz_private.guest_inquiry_claims where inquiry_id=inquiry.id;
 moment:=clock_timestamp();
 if claim.used_at is not null or (claim.issued_at is not null and
   (p_network is null or claim.issued_at>moment-interval '2 minutes')) then return null; end if;
 window_start:=moment;
 window_count:=1;
 if claim.window_started_at>moment-interval '24 hours' then
  if claim.window_count>=3 then return null; end if;
  window_start:=claim.window_started_at;
  window_count:=claim.window_count+1;
 end if;
 insert into dz_private.guest_inquiry_claims(inquiry_id,token_hash,issued_at,expires_at,window_started_at,window_count)
 values(inquiry.id,p_hash,moment,moment+interval '24 hours',window_start,window_count)
 on conflict(inquiry_id) do update set token_hash=excluded.token_hash,issued_at=excluded.issued_at,
  expires_at=excluded.expires_at,window_started_at=excluded.window_started_at,window_count=excluded.window_count;
 select payload->>'language' into language_code from dz_private.guest_receipts where inquiry_id=inquiry.id;
 return jsonb_build_object('email',btrim(inquiry.contact_email),'language',language_code);
end $$;

create function public.redeem_guest_inquiry_claim(p_hash text,p_user uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare inquiry public.transport_inquiries; target uuid; account_email text; manual_offer uuid;
begin
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' or p_user is null then return null; end if;
 select lower(btrim(email)) into account_email from auth.users
 where id=p_user and email_confirmed_at is not null and nullif(btrim(email),'') is not null
 for share;
 if not found then return null; end if;
 select c.inquiry_id into target from dz_private.guest_inquiry_claims c where c.token_hash=p_hash;
 if not found then return null; end if;
 select * into inquiry from public.transport_inquiries where id=target for update;
 if not found or lower(btrim(inquiry.contact_email)) is distinct from account_email
  or not dz_private.guest_claim_eligible(inquiry)
  or not exists(select 1 from dz_private.guest_receipts g where g.inquiry_id=target
   and lower(btrim(g.payload#>>'{contact,email}'))=account_email) then return null; end if;
 -- Recheck the token after locking the same inquiry row used for issuance and booking.
 perform 1 from dz_private.guest_inquiry_claims
 where inquiry_id=target and token_hash=p_hash and expires_at>clock_timestamp() and used_at is null;
 if not found then return null; end if;
 select q.id into manual_offer from public.transport_quotes q
 where q.inquiry_id=target and q.opportunity_id is null and q.status in ('draft','sent')
  and q.valid_until>=current_date
  and not exists(select 1 from dz_private.booking_offer_terms t where t.customer_quote_id=q.id)
 order by q.created_at desc,q.id limit 1;
 update public.transport_inquiries set customer_id=p_user where id=target and customer_id is null;
 if not found then return null; end if;
 update dz_private.guest_inquiry_claims set used_at=clock_timestamp(),manual_offer_id=manual_offer where inquiry_id=target;
 return target;
end $$;

revoke execute on function public.issue_guest_inquiry_claim(text,text,text,text),public.redeem_guest_inquiry_claim(text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.issue_guest_inquiry_claim(text,text,text,text),public.redeem_guest_inquiry_claim(text,uuid)
 to service_role;

-- Avoid recording manual guest acceptance after ownership changed while the administrator waited for the lock.
create or replace function public.record_guest_acceptance(p_quote uuid,p_evidence text)
returns void language plpgsql security definer set search_path='' as $$
declare inquiry uuid;
begin
 if not dz_private.has_role('admin') or p_evidence is null or length(trim(p_evidence)) not between 12 and 4000 then
  raise exception 'Unavailable';
 end if;
 select i.id into inquiry from public.transport_inquiries i
 join public.transport_quotes q on q.inquiry_id=i.id
 where q.id=p_quote and q.opportunity_id is null and i.customer_id is null for update of i;
 if not found then raise exception 'Unavailable'; end if;
 perform dz_private.accept_offer(p_quote,inquiry);
 insert into public.internal_notes(inquiry_id,author_id,body) values(inquiry,auth.uid(),p_evidence);
end $$;

create or replace function public.booking_offer_details(p_quote uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('carrier',t.carrier_name,'amount_minor',q.amount_minor,'currency',q.currency,
  'origin',i.origin,'destination',i.destination,'schedule',t.schedule,'conditions',t.conditions,
  'valid_until',q.valid_until,'vat',q.vat_treatment)
 from dz_private.booking_offer_terms t join public.transport_quotes q on q.id=p_quote
 join public.transport_inquiries i on i.id=q.inquiry_id
 where p_quote in (t.bid_id,t.customer_quote_id)
 and (dz_private.owns_inquiry(i.id) or dz_private.has_role('admin'))
 and q.status in ('sent','accepted','withdrawn')
 and (q.opportunity_id is null or dz_private.has_role('admin') or (public.v8_available() and exists(
  select 1 from public.transport_opportunities op where op.id=q.opportunity_id and op.open)))
 union all
 select jsonb_build_object('legacy_quick_deal',true)
 from public.transport_quotes q join dz_private.quick_deals d on d.inquiry_id=q.inquiry_id
 where q.id=p_quote and q.opportunity_id is null and q.status='sent'
  and (dz_private.owns_inquiry(q.inquiry_id) or dz_private.has_role('admin'))
 union all
 select jsonb_build_object('legacy_guest_offer',true)
 from dz_private.guest_inquiry_claims c join public.transport_quotes q on q.id=c.manual_offer_id
 where q.id=p_quote and q.status='sent' and q.valid_until>=current_date and dz_private.owns_inquiry(q.inquiry_id)
  and not exists(select 1 from dz_private.booking_offer_terms t where t.customer_quote_id=q.id);
$$;

commit;
