begin;

-- Keep the existing public listing route for shared links and authorized order history.
create or replace function public.marketplace_load_detail(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('category',l.category,'origin_country',l.origin_country,'destination_country',l.destination_country,
  'test_data',l.test_data,'published',l.published,'state',i.status,'pickup_place',l.pickup_place,'delivery_place',l.delivery_place,
  'pickup_city',d.pickup_city,'delivery_city',d.delivery_city,'pickup_postal',d.pickup_postal,'delivery_postal',d.delivery_postal,'description',d.summary,'photos',d.photos,
  'length_cm',d.length_cm,'width_cm',d.width_cm,'height_cm',d.height_cm,'weight_kg',d.weight_kg,
  'pickup_date',d.pickup_date,'delivery_date',d.delivery_date,'profile',p.public_id,
  'my_bid',case when dz_private.has_role('partner') then (select jsonb_build_object('id',q.id,'status',q.status)
    from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
    where op.inquiry_id=i.id and op.partner_id=auth.uid()) end,
  'can_ask',dz_private.marketplace_open(i.id) and dz_private.can_ask_load(i.id),
  'can_bid',dz_private.marketplace_open(i.id) and dz_private.has_role('partner') and i.customer_id<>auth.uid()
    and not exists(select 1 from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
      where op.inquiry_id=i.id and op.partner_id=auth.uid()))
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join dz_private.marketplace_load_details d on d.inquiry_id=i.id
 left join dz_private.marketplace_profiles p on p.user_id=i.customer_id and p.visible
 where l.public_id=p_load and (dz_private.marketplace_open(i.id)
  or dz_private.owns_inquiry(i.id) or dz_private.assigned(i.id) or dz_private.has_role('admin'));
$$;

alter table dz_private.marketplace_profiles add column publish_on_confirmation boolean not null default false;

-- Preserve the existing profile IDs and chosen visibility. Old accounts get a hidden
-- profile. New accounts get a neutral public alias, exposed by the existing RPC only
-- after email confirmation. The alias never uses the account ID or registration data.
insert into dz_private.marketplace_profiles(user_id,display_name,visible)
select u.id,'DZ-'||upper(translate(left(replace(gen_random_uuid()::text,'-',''),12),'0123456789','ghijklmnop')),false
from auth.users u
on conflict(user_id) do nothing;

create function dz_private.create_signup_marketplace_profile() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into dz_private.marketplace_profiles(user_id,display_name,visible,publish_on_confirmation)
  values(new.id,'DZ-'||upper(translate(left(replace(gen_random_uuid()::text,'-',''),12),'0123456789','ghijklmnop')),
   new.email_confirmed_at is not null,new.email_confirmed_at is null)
  on conflict(user_id) do nothing;
 elsif new.email_confirmed_at is not null then
  update dz_private.marketplace_profiles set visible=true,publish_on_confirmation=false
   where user_id=new.id and publish_on_confirmation;
 end if;
 return new;
end $$;
create trigger signup_marketplace_profile after insert or update of email_confirmed_at on auth.users
 for each row execute function dz_private.create_signup_marketplace_profile();
revoke execute on function dz_private.create_signup_marketplace_profile() from public,anon,authenticated;

-- The canonical reference exists from intake. A reference grants no access.
create function public.transport_request_page(p_reference text) returns jsonb
language sql stable security definer set search_path='' as $$
 with target as materialized (
  select i.id from public.transport_inquiries i
  where i.reference=case when p_reference ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then p_reference::uuid end
  union all
  select g.inquiry_id from dz_private.guest_receipts g
  where p_reference ~ '^DZT-[0-9]{8}-[A-Z0-9]{6}$' and g.client_reference=p_reference
 )
 select case when access.owner or access.carrier or access.manager then
  jsonb_build_object('id',i.id,'reference',i.reference,'load_id',l.public_id,'state',i.status,
   'origin',coalesce(nullif(g.payload->'pickup'->>'pickupAddress',''),i.origin),
   'destination',coalesce(nullif(g.payload->'delivery'->>'deliveryAddress',''),i.destination),
   'description',case when access.owner or access.manager then i.description end,
   'role',case when access.owner then 'customer' when access.carrier then 'carrier' else 'manager' end,
   'order_id',o.id,'chat_id',c.id,'payment_id',pay.id)
  else jsonb_build_object('load_id',l.public_id) end
 from target join public.transport_inquiries i on i.id=target.id
 left join dz_private.published_loads l on l.inquiry_id=i.id
 left join dz_private.guest_receipts g on g.inquiry_id=i.id
 left join public.transport_orders o on o.inquiry_id=i.id
 left join public.transport_conversations c on c.order_id=o.id and c.closed_at is null and dz_private.can_chat(c.id)
 left join lateral (select p.id from public.transport_payments p where p.inquiry_id=i.id and not p.superseded
  and p.state in ('checkout_pending','payment_failed') and dz_private.owns_inquiry(i.id) order by p.created_at desc limit 1) pay on true
 cross join lateral (select dz_private.owns_inquiry(i.id) owner,dz_private.marketplace_confirmed_carrier(i.id) carrier,
  dz_private.has_role('admin') manager) access
 where access.owner or access.carrier or access.manager
  or (p_reference !~ '^DZT-' and dz_private.marketplace_open(i.id))
 limit 1
$$;
revoke execute on function public.transport_request_page(text) from public,anon,authenticated;
grant execute on function public.transport_request_page(text) to anon,authenticated;

commit;
