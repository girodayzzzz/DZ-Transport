begin;

alter table public.transport_opportunities add column marketplace boolean not null default false;
alter table public.transport_quotes drop constraint transport_quotes_status_check;
alter table public.transport_quotes add constraint transport_quotes_status_check
 check (status in ('draft','sent','accepted','withdrawn','rejected'));

create function dz_private.marketplace_open(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select dz_private.is_public_load(p_inquiry) and not exists(
  select 1 from dz_private.quick_deals d where d.inquiry_id=p_inquiry and d.cancelled_at is null
 );
$$;
revoke execute on function dz_private.marketplace_open(uuid) from public,anon,authenticated;

alter table dz_private.published_loads
 add column pickup_place text check(pickup_place ~ '^[A-Z]{2}-[0-9]{1,12}$'),
 add column delivery_place text check(delivery_place ~ '^[A-Z]{2}-[0-9]{1,12}$');

create table dz_private.marketplace_profiles (
 user_id uuid primary key references auth.users on delete cascade,
 public_id uuid not null unique default gen_random_uuid(),
 display_name text not null check(length(display_name) between 2 and 60),
 visible boolean not null default false
);
alter table dz_private.marketplace_profiles enable row level security;
revoke all on dz_private.marketplace_profiles from public,anon,authenticated;

create function public.my_marketplace_profile()
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',public_id,'name',display_name,'visible',visible)
 from dz_private.marketplace_profiles where user_id=auth.uid() and dz_private.confirmed();
$$;
create function public.save_marketplace_profile(p_name text,p_visible boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.confirmed() or p_visible is null then raise exception 'Unavailable'; end if;
 if not p_visible then
  update dz_private.marketplace_profiles set visible=false where user_id=auth.uid();
  return;
 end if;
 if p_name is null or length(btrim(p_name)) not between 2 and 60
  or btrim(p_name) !~ '^[[:alnum:][:space:]._-]+$' or p_name !~ '[[:alpha:]]'
  or regexp_replace(p_name,'[^0-9]','','g') ~ '[0-9]{7}'
 then raise exception 'Invalid public display name'; end if;
 insert into dz_private.marketplace_profiles(user_id,display_name,visible)
 values(auth.uid(),btrim(p_name),true)
 on conflict(user_id) do update set display_name=excluded.display_name,visible=true;
end $$;

create function public.marketplace_public_profile(p_profile uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('name',p.display_name,'carrier',exists(
  select 1 from public.user_roles r where r.user_id=p.user_id and r.role='partner' and r.approved
 ),'completed_customer',(select count(*) from public.transport_inquiries i where i.customer_id=p.user_id and i.status='completed'),
 'completed_carrier',(select count(*) from public.transport_assignments a join public.transport_orders o on o.id=a.order_id
  join public.transport_inquiries i on i.id=o.inquiry_id where a.partner_id=p.user_id and i.status='completed'))
 from dz_private.marketplace_profiles p join auth.users u on u.id=p.user_id
 where p.public_id=p_profile and p.visible and u.email_confirmed_at is not null;
$$;

-- The optional city identifiers refer to a local gazetteer, not street addresses.
create function public.publish_marketplace_load(p_inquiry uuid,p_category text,p_origin text,p_destination text,
 p_test boolean,p_published boolean,p_pickup text,p_delivery text)
returns uuid language plpgsql security definer set search_path='' as $$
declare publication uuid;
begin
 if (p_pickup is not null and left(p_pickup,2) is distinct from p_origin)
  or (p_delivery is not null and left(p_delivery,2) is distinct from p_destination)
 then raise exception 'City does not match country'; end if;
 publication:=public.publish_load(p_inquiry,p_category,p_origin,p_destination,p_test,p_published);
 update dz_private.published_loads set pickup_place=p_pickup,delivery_place=p_delivery where public_id=publication;
 return publication;
end $$;

create function public.marketplace_public_route(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('pickup_place',l.pickup_place,'delivery_place',l.delivery_place,'profile',p.public_id)
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join dz_private.marketplace_profiles p on p.user_id=i.customer_id and p.visible
 where l.public_id=p_load and dz_private.is_public_load(i.id);
$$;

create table dz_private.marketplace_insurance (
 bid_id uuid primary key references public.transport_quotes on delete cascade,
 kind text not null check(kind in ('carrier_liability','cargo_policy')),
 document bytea not null check(octet_length(document) between 5 and 2097152 and substring(document from 1 for 5)=decode('255044462d','hex'))
);
alter table dz_private.marketplace_insurance enable row level security;
revoke all on dz_private.marketplace_insurance from public,anon,authenticated;

create function public.marketplace_insurance_document(p_bid uuid)
returns text language sql stable security definer set search_path='' as $$
 select encode(d.document,'base64') from dz_private.marketplace_insurance d
 join public.transport_quotes q on q.id=d.bid_id
 join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace
 where q.id=p_bid and (dz_private.has_role('admin')
  or (op.partner_id=auth.uid() and dz_private.has_role('partner'))
  or (q.status in ('sent','accepted') and dz_private.owns_inquiry(q.inquiry_id)));
$$;

-- Return only publication fields, never the underlying inquiry or contact data.
create function public.marketplace_loads(p_offset integer default 0)
returns table(load_id uuid, category text, origin_country text, destination_country text,
 test_data boolean, bid_status text, pickup_place text, delivery_place text, profile uuid)
language sql stable security definer set search_path='' as $$
 select l.public_id,l.category,l.origin_country,l.destination_country,l.test_data,q.status,l.pickup_place,l.delivery_place,p.public_id
 from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 left join public.transport_opportunities op on op.inquiry_id=i.id and op.partner_id=auth.uid()
 left join public.transport_quotes q on q.opportunity_id=op.id
 left join dz_private.marketplace_profiles p on p.user_id=i.customer_id and p.visible
 where dz_private.has_role('partner') and i.customer_id<>auth.uid()
  and dz_private.marketplace_open(i.id)
 order by i.created_at desc,l.public_id
 limit 100 offset greatest(p_offset,0);
$$;

create function public.submit_marketplace_offer(p_load uuid,p_amount integer,p_currency text,p_vat text,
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
 where l.public_id=p_load and i.customer_id<>auth.uid()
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

create function public.marketplace_customer_offers(p_offset integer default 0)
returns table(id uuid,inquiry_id uuid,reference uuid,carrier text,amount_minor integer,currency text,
 vat text,origin text,destination text,schedule text,conditions text,valid_until date,status text,actionable boolean,profile uuid,insurance_kind text)
language sql stable security definer set search_path='' as $$
 select q.id,i.id,i.reference,t.carrier_name,q.amount_minor,q.currency,q.vat_treatment,i.origin,i.destination,
  t.schedule,t.conditions,q.valid_until,q.status,
  (q.status='sent' and q.valid_until>=current_date and op.open and t.customer_quote_id is null
   and dz_private.marketplace_open(i.id) and exists(
    select 1 from public.user_roles r where r.user_id=t.carrier_id and r.role='partner' and r.approved
   )),p.public_id,d.kind
 from public.transport_inquiries i join public.transport_quotes q on q.inquiry_id=i.id
 join public.transport_opportunities op on op.id=q.opportunity_id and op.marketplace
 join dz_private.booking_offer_terms t on t.bid_id=q.id
 left join dz_private.marketplace_profiles p on p.user_id=t.carrier_id and p.visible
 left join dz_private.marketplace_insurance d on d.bid_id=q.id
 where i.customer_id=auth.uid() and dz_private.confirmed()
 order by q.created_at desc,q.id
 limit 100 offset greatest(p_offset,0);
$$;

create function public.decide_marketplace_offer(p_offer uuid,p_accept boolean) returns void
language plpgsql security definer set search_path='' as $$
declare i public.transport_inquiries; q public.transport_quotes; t dz_private.booking_offer_terms; customer_quote uuid;
begin
 if not dz_private.confirmed() or p_accept is null then raise exception 'Unavailable'; end if;
 select ti.* into i from public.transport_inquiries ti join public.transport_quotes b on b.inquiry_id=ti.id
 join public.transport_opportunities op on op.id=b.opportunity_id and op.marketplace
 where b.id=p_offer and ti.customer_id=auth.uid() for update of ti;
 if not found then raise exception 'Unavailable'; end if;
 if p_accept and exists(select 1 from dz_private.booking_agreements a where a.bid_id=p_offer and a.customer_id=auth.uid())
 then return; end if;
 select * into strict q from public.transport_quotes where id=p_offer for update;
 if p_accept=false and q.status='rejected' then return; end if;
 select * into strict t from dz_private.booking_offer_terms where bid_id=q.id;
 if not dz_private.marketplace_open(i.id) or q.status<>'sent' or q.valid_until<current_date
  or t.customer_quote_id is not null or not exists(select 1 from public.transport_opportunities where id=q.opportunity_id and open)
  or exists(select 1 from public.transport_payments where inquiry_id=i.id and state<>'expired' and not superseded)
 then raise exception 'Unavailable'; end if;
 if not p_accept then
  update public.transport_quotes set status='rejected' where id=q.id;
  return;
 end if;
 -- Paid transport deployments keep their existing payment and assignment flow.
 if public.v8_available() then raise exception 'Select a payable carrier bid'; end if;
 perform 1 from public.user_roles where user_id=t.carrier_id and role='partner' and approved for share;
 if not found or t.carrier_id=i.customer_id then raise exception 'Unavailable'; end if;
 insert into public.transport_quotes(inquiry_id,amount_minor,currency,vat_treatment,valid_until,status)
 values(i.id,q.amount_minor,q.currency,q.vat_treatment,q.valid_until,'sent') returning id into customer_quote;
 insert into public.quote_costs(quote_id,carrier_minor,expenses_minor) values(customer_quote,q.amount_minor,0);
 update dz_private.booking_offer_terms set customer_quote_id=customer_quote where bid_id=q.id;
 update public.transport_opportunities set open=false where inquiry_id=i.id and open;
 update public.transport_inquiries set status='offer_sent' where id=i.id;
 perform dz_private.accept_offer(customer_quote,i.id);
 update public.transport_quotes bid set status='rejected'
 from public.transport_opportunities op
 where op.id=bid.opportunity_id and op.marketplace and bid.inquiry_id=i.id and bid.status='sent';
end $$;

revoke execute on function public.marketplace_loads(integer),public.marketplace_customer_offers(integer),
 public.submit_marketplace_offer(uuid,integer,text,text,date,text,text,text,text,text),public.decide_marketplace_offer(uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.marketplace_loads(integer),public.marketplace_customer_offers(integer),
 public.submit_marketplace_offer(uuid,integer,text,text,date,text,text,text,text,text),public.decide_marketplace_offer(uuid,boolean)
 to authenticated;
revoke execute on function public.my_marketplace_profile(),public.save_marketplace_profile(text,boolean),
 public.marketplace_insurance_document(uuid),public.publish_marketplace_load(uuid,text,text,text,boolean,boolean,text,text),
 public.marketplace_public_profile(uuid),public.marketplace_public_route(uuid)
 from public,anon,authenticated;
grant execute on function public.my_marketplace_profile(),public.save_marketplace_profile(text,boolean),
 public.marketplace_insurance_document(uuid),public.publish_marketplace_load(uuid,text,text,text,boolean,boolean,text,text)
 to authenticated;
grant execute on function public.marketplace_public_profile(uuid),public.marketplace_public_route(uuid) to anon,authenticated;
notify pgrst,'reload schema';

commit;
