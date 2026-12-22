begin;

-- Saved locations are private to the verified account, including manager and carrier sessions.
create table public.saved_transport_locations (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users on delete cascade,
 label text not null check (length(btrim(label)) between 1 and 80),
 country text not null check (country ~ '^[A-Z]{2}$'),
 city text not null check (length(btrim(city)) between 1 and 120),
 postal text not null check (length(btrim(postal)) between 1 and 24),
 address text not null default '' check (length(address)<=180),
 site_type text not null check (site_type in ('residential','commercial'))
);
create index on public.saved_transport_locations(owner_id,label,id);
alter table public.saved_transport_locations enable row level security;
revoke all on public.saved_transport_locations from public,anon,authenticated;
grant select,insert,update,delete on public.saved_transport_locations to authenticated;
create policy saved_transport_locations_owner on public.saved_transport_locations to authenticated
 using (owner_id=auth.uid() and dz_private.confirmed())
 with check (owner_id=auth.uid() and dz_private.confirmed());

create table dz_private.carrier_showcases (
 owner_id uuid primary key references auth.users on delete cascade,
 services text not null check (length(services)<=500),
 coverage text not null check (length(coverage)<=500),
 fleet text not null check (length(fleet)<=1000),
 photos text[] not null check (cardinality(photos)<=3)
);
alter table dz_private.carrier_showcases enable row level security;
revoke all on dz_private.carrier_showcases from public,anon,authenticated;

create function public.my_carrier_showcase() returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(s)-'owner_id' from dz_private.carrier_showcases s
 where s.owner_id=auth.uid() and dz_private.has_role('partner')
$$;

-- Small JPEGs are delivered through the same visibility check as the showcase.
-- They have no separate public file URL that remains accessible after unpublishing.
create function public.save_carrier_showcase(p_services text,p_coverage text,p_fleet text,p_photos text[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.has_role('partner') then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_photos is null or cardinality(p_photos)>3 or exists(
  select 1 from unnest(p_photos) photo where
   photo is null or length(photo)>170000 or photo !~ '^/9j/[A-Za-z0-9+/]+={0,2}$'
   or octet_length(decode(photo,'base64'))>125000
 ) then raise exception 'Invalid photo' using errcode='22023'; end if;
 insert into dz_private.carrier_showcases(owner_id,services,coverage,fleet,photos)
 values(auth.uid(),btrim(p_services),btrim(p_coverage),btrim(p_fleet),p_photos)
 on conflict(owner_id) do update set services=excluded.services,coverage=excluded.coverage,
  fleet=excluded.fleet,photos=excluded.photos;
end $$;

create function public.carrier_public_showcase(p_profile uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(s)-'owner_id'
 from dz_private.carrier_showcases s
 join dz_private.marketplace_profiles p on p.user_id=s.owner_id
 join auth.users u on u.id=s.owner_id
 where p.public_id=p_profile and p.visible and u.email_confirmed_at is not null
 and exists(select from public.user_roles r where r.user_id=s.owner_id and r.role='partner' and r.approved)
$$;

-- Copy only the route and structured cargo. Dates, contacts, offer and payment
-- references, request IDs, and route confirmations belong to the original inquiry.
create function public.repeat_transport_inquiry(p_inquiry uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('transportCategory',r.payload->'transportCategory',
  'pickup',r.payload->'pickup','delivery',r.payload->'delivery','cargo',r.payload->'cargo')
 from dz_private.guest_receipts r join public.transport_inquiries i on i.id=r.inquiry_id
 where i.id=p_inquiry and i.customer_id=auth.uid() and dz_private.confirmed() and i.archived_at is null
 order by r.created_at desc,r.client_reference desc limit 1
$$;

revoke execute on function public.my_carrier_showcase(),public.save_carrier_showcase(text,text,text,text[]),
 public.carrier_public_showcase(uuid),public.repeat_transport_inquiry(uuid) from public,anon,authenticated;
grant execute on function public.my_carrier_showcase(),public.save_carrier_showcase(text,text,text,text[]),
 public.repeat_transport_inquiry(uuid) to authenticated;
grant execute on function public.carrier_public_showcase(uuid) to anon,authenticated;

commit;
