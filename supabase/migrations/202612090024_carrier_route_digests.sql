begin;

alter table dz_private.published_loads add column published_at timestamptz;
create index published_loads_digest_idx on dz_private.published_loads
 (origin_country,destination_country,published_at)
 where published and not test_data;

create function dz_private.record_load_publication() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.published and not new.test_data and
  (tg_op='INSERT' or not old.published or old.test_data) then
  new.published_at:=now();
 end if;
 return new;
end $$;
create trigger record_load_publication before insert or update of published,test_data on dz_private.published_loads
 for each row execute function dz_private.record_load_publication();

create table dz_private.carrier_route_digests (
 carrier_id uuid primary key references auth.users(id) on delete cascade,
 filters text[] not null,
 pickup_places text[],
 delivery_places text[],
 pickup_by date,
 enabled boolean not null,
 after_publication timestamptz not null default now(),
 next_attempt_at timestamptz not null default now(),
 delivered_at timestamptz,
 job_id uuid,
 lease_id uuid,
 cutoff timestamptz
);
alter table dz_private.carrier_route_digests enable row level security;
revoke all on dz_private.carrier_route_digests from public,anon,authenticated;

create function public.carrier_route_digest() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('filters',d.filters,'enabled',d.enabled)
 from dz_private.carrier_route_digests d
 where d.carrier_id=auth.uid() and dz_private.has_role('partner')
$$;

create function public.save_carrier_route_digest(
 p_filters text[],p_enabled boolean,p_pickup text[],p_delivery text[],p_pickup_by date
) returns void language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.has_role('partner') or p_enabled is null or array_lower(p_filters,1) is distinct from 1
  or cardinality(p_filters) is distinct from 8 or exists(select 1 from unnest(p_filters) f where f is null or length(f)>120)
  or (p_enabled and (p_filters[1] !~ '^[A-Z]{2}$' or p_filters[2] !~ '^[A-Z]{2}$'))
  or (p_filters[3]<>'' and p_filters[3] not in ('vehicle','pallet','cargo','moving','express','special'))
  or cardinality(p_pickup)>2000 or cardinality(p_delivery)>2000
  or exists(select 1 from unnest(p_pickup) id where id is null or id !~ '^[A-Z]{2}-[0-9]{1,12}$' or left(id,2)<>p_filters[1])
  or exists(select 1 from unnest(p_delivery) id where id is null or id !~ '^[A-Z]{2}-[0-9]{1,12}$' or left(id,2)<>p_filters[2])
 then raise exception 'Invalid saved route'; end if;

 insert into dz_private.carrier_route_digests(carrier_id,filters,pickup_places,delivery_places,pickup_by,enabled)
 values(auth.uid(),p_filters,p_pickup,p_delivery,p_pickup_by,p_enabled)
 on conflict (carrier_id) do update set filters=excluded.filters,pickup_places=excluded.pickup_places,
  delivery_places=excluded.delivery_places,pickup_by=excluded.pickup_by,enabled=excluded.enabled,
  after_publication=now(),next_attempt_at=now(),job_id=null,lease_id=null,cutoff=null
 where (carrier_route_digests.filters,carrier_route_digests.pickup_places,carrier_route_digests.delivery_places,
  carrier_route_digests.pickup_by,carrier_route_digests.enabled) is distinct from
  (excluded.filters,excluded.pickup_places,excluded.delivery_places,excluded.pickup_by,excluded.enabled);
end $$;

create function public.claim_carrier_route_digest() returns table(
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
   join public.transport_inquiries i on i.id=l.inquiry_id and i.customer_id<>s.carrier_id
   left join dz_private.marketplace_load_details d on d.inquiry_id=l.inquiry_id
   where l.published and not l.test_data and l.published_at>s.after_publication
    and l.published_at<=case when s.cutoff>now()-interval '2 hours' then s.cutoff else now() end
    and l.origin_country=s.filters[1] and l.destination_country=s.filters[2]
    and (s.filters[3]='' or l.category=s.filters[3])
    and (s.pickup_by is null or d.pickup_date between current_date and s.pickup_by)
    and (s.pickup_places is null or l.pickup_place=any(s.pickup_places))
    and (s.delivery_places is null or l.delivery_place=any(s.delivery_places))
    and dz_private.marketplace_open(l.inquiry_id)
  )
  order by s.next_attempt_at,s.carrier_id limit 1 for update of s skip locked
 )
 update dz_private.carrier_route_digests s set job_id=case when s.cutoff>now()-interval '2 hours' then s.job_id else gen_random_uuid() end,
  lease_id=gen_random_uuid(),cutoff=case when s.cutoff>now()-interval '2 hours' then s.cutoff else now() end,next_attempt_at=now()+interval '30 minutes'
 from candidate c where c.carrier_id=s.carrier_id
 returning s.job_id,s.lease_id,c.email,s.filters[1],s.filters[2]
$$;

create function public.finish_carrier_route_digest(p_id uuid,p_lease uuid,p_sent boolean) returns void
language sql volatile security definer set search_path='' as $$
 update dz_private.carrier_route_digests s set lease_id=null,
  delivered_at=case when p_sent then now() else delivered_at end,
  after_publication=case when p_sent then cutoff else after_publication end,
  cutoff=case when p_sent then null else cutoff end,
  job_id=case when p_sent then null else job_id end
 where s.job_id=p_id and s.lease_id=p_lease
$$;

revoke execute on function public.carrier_route_digest(),public.save_carrier_route_digest(text[],boolean,text[],text[],date),
 public.claim_carrier_route_digest(),public.finish_carrier_route_digest(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.carrier_route_digest(),public.save_carrier_route_digest(text[],boolean,text[],text[],date)
 to authenticated;
grant execute on function public.claim_carrier_route_digest(),public.finish_carrier_route_digest(uuid,uuid,boolean) to service_role;
commit;
