begin;

-- Keep the existing RPC available to deployments that still use the old projection.
create function public.marketplace_loads_with_dates(p_offset integer default 0)
returns table(load_id uuid, category text, origin_country text, destination_country text,
 test_data boolean, bid_status text, pickup_place text, delivery_place text, profile uuid,
 pickup_date date)
language sql stable security definer set search_path='' as $$
 select m.load_id,m.category,m.origin_country,m.destination_country,m.test_data,m.bid_status,
  m.pickup_place,m.delivery_place,m.profile,d.pickup_date
 from public.marketplace_loads(p_offset) with ordinality m
 left join lateral (
  select details.pickup_date
  from dz_private.published_loads l
  join dz_private.marketplace_load_details details on details.inquiry_id=l.inquiry_id
  where l.public_id=m.load_id
 ) d on true
 order by m.ordinality
$$;

create table dz_private.delivery_evidence (
 order_id uuid primary key references public.transport_orders(id) on delete cascade,
 document bytea not null check(octet_length(document) between 5 and 2097152),
 uploaded_at timestamptz not null default now()
);
create table dz_private.carrier_reviews (
 order_id uuid primary key references public.transport_orders(id) on delete cascade,
 carrier_id uuid not null references auth.users(id) on delete cascade,
 rating smallint not null check(rating between 1 and 5)
);
create index carrier_reviews_carrier_id on dz_private.carrier_reviews(carrier_id);
alter table dz_private.delivery_evidence enable row level security;
alter table dz_private.carrier_reviews enable row level security;
revoke all on dz_private.delivery_evidence,dz_private.carrier_reviews from public,anon,authenticated;

create function public.delivery_order_state(p_order_ids uuid[])
returns table(order_id uuid,has_proof boolean,rating smallint)
language sql stable security definer set search_path='' as $$
 select o.id,e.order_id is not null,r.rating
 from public.transport_orders o
 left join dz_private.delivery_evidence e on e.order_id=o.id
 left join dz_private.carrier_reviews r on r.order_id=o.id
 where cardinality(p_order_ids)<=100 and o.id=any(p_order_ids) and dz_private.booking_party(o.id) is not null
$$;

create function public.upload_delivery_proof(p_order uuid,p_document text) returns void
language plpgsql security definer set search_path='' as $$
declare state public.transport_status; document_bytes bytea;
begin
 select i.status into state from public.transport_orders o
 join public.transport_inquiries i on i.id=o.inquiry_id where o.id=p_order for update of i;
 if not found or dz_private.booking_party(p_order) is distinct from 'carrier'
  or state not in ('in_transit','delivered','completed') then raise exception 'Unavailable'; end if;
 if p_document is null or length(p_document)>2796204 then raise exception 'Invalid PDF'; end if;
 document_bytes:=decode(p_document,'base64');
 if octet_length(document_bytes)>2097152 or substring(document_bytes for 5)<>decode('255044462d','hex')
 then raise exception 'Invalid PDF'; end if;
 insert into dz_private.delivery_evidence(order_id,document) values(p_order,document_bytes)
 on conflict(order_id) do nothing;
end $$;

create function public.download_delivery_proof(p_order uuid) returns text
language sql stable security definer set search_path='' as $$
 select encode(document,'base64') from dz_private.delivery_evidence
 where order_id=p_order and dz_private.booking_party(p_order) is not null
$$;

create function public.rate_completed_carrier(p_order uuid,p_rating smallint) returns void
language plpgsql security definer set search_path='' as $$
declare state public.transport_status; carrier uuid;
begin
 select i.status,a.partner_id into state,carrier from public.transport_orders o
 join public.transport_inquiries i on i.id=o.inquiry_id
 join public.transport_assignments a on a.order_id=o.id where o.id=p_order for update of i,a;
 if not found or dz_private.booking_party(p_order) is distinct from 'customer'
  or state is distinct from 'completed' or carrier is null then raise exception 'Unavailable'; end if;
 insert into dz_private.carrier_reviews(order_id,carrier_id,rating) values(p_order,carrier,p_rating)
 on conflict(order_id) do nothing;
end $$;

create function public.marketplace_carrier_rating(p_profile uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('count',count(r.order_id),'average',round(avg(r.rating),1))
 from dz_private.marketplace_profiles p join auth.users u on u.id=p.user_id
 join dz_private.carrier_reviews r on r.carrier_id=p.user_id
 join public.transport_orders o on o.id=r.order_id
 join public.transport_inquiries i on i.id=o.inquiry_id
 where p.public_id=p_profile and p.visible and u.email_confirmed_at is not null and i.status='completed'
 group by p.public_id
$$;

revoke execute on function public.marketplace_loads_with_dates(integer),public.delivery_order_state(uuid[]),
 public.upload_delivery_proof(uuid,text),public.download_delivery_proof(uuid),public.rate_completed_carrier(uuid,smallint),
 public.marketplace_carrier_rating(uuid) from public,anon,authenticated;
grant execute on function public.marketplace_loads_with_dates(integer),public.delivery_order_state(uuid[]),
 public.upload_delivery_proof(uuid,text),public.download_delivery_proof(uuid),public.rate_completed_carrier(uuid,smallint) to authenticated;
grant execute on function public.marketplace_carrier_rating(uuid) to anon,authenticated;

commit;
