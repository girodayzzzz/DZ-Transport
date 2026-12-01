begin;

-- Keep the publication separate from raw inquiry fields and guest receipts.
create table dz_private.marketplace_load_details (
 inquiry_id uuid primary key references dz_private.published_loads(inquiry_id) on delete cascade,
 summary text check(length(summary) between 1 and 1500),
 pickup_city text check(pickup_city ~ '^[[:alpha:]][[:alpha:] .''’()-]{0,79}$'),
 delivery_city text check(delivery_city ~ '^[[:alpha:]][[:alpha:] .''’()-]{0,79}$'),
 pickup_postal text check(pickup_postal ~ '^[A-Z0-9][A-Z0-9 -]{0,11}$'),
 delivery_postal text check(delivery_postal ~ '^[A-Z0-9][A-Z0-9 -]{0,11}$'),
 length_cm numeric check(length_cm > 0 and length_cm <= 100000),
 width_cm numeric check(width_cm > 0 and width_cm <= 100000),
 height_cm numeric check(height_cm > 0 and height_cm <= 100000),
 weight_kg numeric check(weight_kg > 0 and weight_kg <= 1000000),
 pickup_date date,
 delivery_date date,
 photos text[] not null default array[]::text[] check(cardinality(photos)<=3),
 check(pickup_date is null or delivery_date is null or pickup_date<=delivery_date)
);
alter table dz_private.marketplace_load_details enable row level security;
revoke all on dz_private.marketplace_load_details from public,anon,authenticated;

create function dz_private.marketplace_public_text_ok(p_inquiry uuid,p_text text)
returns boolean language sql stable set search_path='' as $$
 select p_text is null or (p_text !~* '(@|https?://|www\.|\+?[0-9][0-9 ./()-]{6,}[0-9]|[0-9]{1,3}\.[0-9]{3,})'
 and not exists(
  select 1 from public.transport_inquiries i
  left join dz_private.guest_receipts g on g.inquiry_id=i.id
  cross join lateral (values (i.contact_name),(i.origin),(i.destination),
   (g.payload->'pickup'->>'pickupAddress'),(g.payload->'delivery'->>'deliveryAddress')) as private(value)
  where i.id=p_inquiry and length(trim(private.value))>=4
   and (private.value=i.contact_name or private.value ~ '[0-9]')
   and strpos(lower(p_text),lower(trim(private.value)))>0
 ));
$$;
revoke execute on function dz_private.marketplace_public_text_ok(uuid,text) from public,anon,authenticated;

-- The existing publication and the reviewed cargo details are saved in one transaction.
create function public.publish_marketplace_request(
 p_inquiry uuid,p_category text,p_origin text,p_destination text,p_test boolean,p_published boolean,
 p_pickup text,p_delivery text,p_details jsonb default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare load_id uuid; photo text; image bytea; marker integer; images text[]:=array[]::text[];
 summary text:=nullif(btrim(p_details->>'summary'),'');
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable'; end if;
 if jsonb_typeof(p_details) is distinct from 'object' or octet_length(p_details::text)>1050000
  or not dz_private.marketplace_public_text_ok(p_inquiry,summary)
  or not dz_private.marketplace_public_text_ok(p_inquiry,p_details->>'pickup_city')
  or not dz_private.marketplace_public_text_ok(p_inquiry,p_details->>'delivery_city') then raise exception 'Invalid public details'; end if;
 if p_details?'photos' then
  for photo in select jsonb_array_elements_text(p_details->'photos') loop
   if photo is null or length(photo)>300000 then raise exception 'Invalid photo'; end if;
   image:=decode(photo,'base64');
   if octet_length(image)<5 or substring(image from 1 for 3)<>decode('ffd8ff','hex')
    or substring(image from octet_length(image)-1)<>decode('ffd9','hex') then raise exception 'Invalid JPEG'; end if;
   -- Browser re-encoding removes EXIF. Do not accept auxiliary JPEG application or comment markers.
   for marker in 225..239 loop
    if position(decode('ff'||to_hex(marker),'hex') in image)>0 then raise exception 'Photo contains metadata'; end if;
   end loop;
   if position(decode('fffe','hex') in image)>0 then raise exception 'Photo contains metadata'; end if;
   images:=array_append(images,photo);
   if cardinality(images)>3 then raise exception 'Too many photos'; end if;
  end loop;
 end if;
 load_id:=public.publish_marketplace_load(p_inquiry,p_category,p_origin,p_destination,p_test,p_published,p_pickup,p_delivery);
 insert into dz_private.marketplace_load_details as d(inquiry_id,summary,pickup_city,delivery_city,pickup_postal,delivery_postal,length_cm,width_cm,height_cm,
  weight_kg,pickup_date,delivery_date,photos)
 values(p_inquiry,summary,nullif(btrim(p_details->>'pickup_city'),''),nullif(btrim(p_details->>'delivery_city'),''),upper(nullif(btrim(p_details->>'pickup_postal'),'')),upper(nullif(btrim(p_details->>'delivery_postal'),'')),
  nullif(p_details->>'length_cm','')::numeric,nullif(p_details->>'width_cm','')::numeric,nullif(p_details->>'height_cm','')::numeric,
  nullif(p_details->>'weight_kg','')::numeric,nullif(p_details->>'pickup_date','')::date,nullif(p_details->>'delivery_date','')::date,images)
 on conflict(inquiry_id) do update set summary=excluded.summary,pickup_city=excluded.pickup_city,delivery_city=excluded.delivery_city,pickup_postal=excluded.pickup_postal,delivery_postal=excluded.delivery_postal,
  length_cm=excluded.length_cm,width_cm=excluded.width_cm,height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,
  pickup_date=excluded.pickup_date,delivery_date=excluded.delivery_date,photos=case when p_details?'photos' then excluded.photos else d.photos end;
 return load_id;
end $$;

create function public.marketplace_load_detail(p_load uuid)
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
 where l.public_id=p_load and ((l.published and i.archived_at is null and not exists(
  select 1 from dz_private.quick_deals q where q.inquiry_id=i.id and q.cancelled_at is null))
  or dz_private.owns_inquiry(i.id) or dz_private.assigned(i.id) or dz_private.has_role('admin'));
$$;

create function dz_private.marketplace_confirmed_carrier(p_inquiry uuid) returns boolean
language sql stable set search_path='' as $$
 select dz_private.assigned(p_inquiry)
 and exists(select 1 from public.transport_inquiries i where i.id=p_inquiry
  and i.status in ('carrier_assigned','scheduled','picked_up','in_transit','delivered','completed'))
 and not exists(select 1 from public.transport_payments p where p.inquiry_id=p_inquiry
  and p.state<>'expired' and not p.superseded
  and (p.state not in ('paid','partially_refunded') or p.partner_id is distinct from auth.uid()));
$$;
revoke execute on function dz_private.marketplace_confirmed_carrier(uuid) from public,anon,authenticated;

create function public.marketplace_request_access(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('owner',dz_private.owns_inquiry(i.id),'order_id',o.id,'chat_id',c.id,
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

create function public.marketplace_request_links()
returns table(inquiry_id uuid,load_id uuid)
language sql stable security definer set search_path='' as $$
 select l.inquiry_id,l.public_id from dz_private.published_loads l
 where dz_private.owns_inquiry(l.inquiry_id) or dz_private.marketplace_confirmed_carrier(l.inquiry_id)
 limit 100;
$$;

-- Keep the existing listing lookup usable for authorized drafts and archived orders.
create or replace function public.load_publication(p_inquiry uuid) returns uuid
language sql stable security definer set search_path='' as $$
 select l.public_id from dz_private.published_loads l where l.inquiry_id=p_inquiry and
 (dz_private.owns_inquiry(l.inquiry_id) or dz_private.marketplace_confirmed_carrier(l.inquiry_id) or dz_private.has_role('admin')
  or (dz_private.is_public_load(l.inquiry_id)
   and (dz_private.can_review_load(l.inquiry_id) or dz_private.can_ask_load(l.inquiry_id))));
$$;

create function public.cancel_marketplace_request(p_load uuid) returns void
language plpgsql security definer set search_path='' as $$
declare inquiry public.transport_inquiries;
begin
 select i.* into inquiry from dz_private.published_loads l join public.transport_inquiries i on i.id=l.inquiry_id
 where l.public_id=p_load and dz_private.owns_inquiry(i.id) for update of i;
 if not found then raise exception 'Unavailable'; end if;
 if inquiry.status='cancelled' then return; end if;
 if inquiry.archived_at is not null or inquiry.status not in
  ('new_inquiry','under_review','awaiting_carrier_offer','offer_prepared','offer_sent')
  or exists(select 1 from public.transport_orders where inquiry_id=inquiry.id)
  or exists(select 1 from dz_private.quick_deals where inquiry_id=inquiry.id and cancelled_at is null)
  or exists(select 1 from public.transport_payments where inquiry_id=inquiry.id and state<>'expired' and not superseded)
 then raise exception 'Unavailable'; end if;
 update public.transport_opportunities set open=false where inquiry_id=inquiry.id and open;
 update public.transport_quotes set status='withdrawn' where inquiry_id=inquiry.id and status in ('sent','draft');
 update public.transport_inquiries set status='cancelled' where id=inquiry.id;
end $$;

-- Existing questions remain moderated. Filter known customer details from the public projection.
create or replace function public.public_load_questions(p_load uuid)
returns table(question text,answer text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select q.question,case when q.answer_public and dz_private.marketplace_public_text_ok(q.inquiry_id,q.answer) then q.answer end,q.created_at
 from dz_private.load_questions q join dz_private.published_loads l on l.inquiry_id=q.inquiry_id
 where l.public_id=p_load and dz_private.is_public_load(l.inquiry_id)
  and q.public_submission and q.question_public and not q.hidden and dz_private.marketplace_public_text_ok(q.inquiry_id,q.question)
 order by q.created_at desc limit 100;
$$;

create or replace function public.list_load_questions(p_inquiry uuid)
returns table(id uuid,question text,answer text,public_submission boolean,question_public boolean,
 answer_public boolean,hidden boolean,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select q.id,q.question,case when roles.private_access or dz_private.marketplace_public_text_ok(q.inquiry_id,q.answer)
  then q.answer end,q.public_submission,q.question_public,q.answer_public,q.hidden,q.created_at
 from dz_private.load_questions q
 cross join lateral (select dz_private.owns_inquiry(q.inquiry_id) or dz_private.has_role('admin')
  or dz_private.marketplace_confirmed_carrier(q.inquiry_id) as private_access) roles
 where q.inquiry_id=p_inquiry and (roles.private_access or dz_private.marketplace_public_text_ok(q.inquiry_id,q.question))
 and (dz_private.can_review_load(p_inquiry) or dz_private.can_ask_load(p_inquiry))
 and (dz_private.has_role('admin') or (not q.hidden and (
  (q.public_submission and (q.question_public or q.author_id=auth.uid() or dz_private.owns_inquiry(p_inquiry)))
  or (not q.public_submission and dz_private.can_review_load(p_inquiry))
 )))
 and (not q.public_submission or q.answer is null or q.answer_public or q.author_id=auth.uid()
  or dz_private.owns_inquiry(p_inquiry) or dz_private.has_role('admin') or dz_private.can_review_load(p_inquiry))
 order by q.created_at desc limit 100;
$$;

create function public.marketplace_customer_offers(p_offset integer,p_load uuid)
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
 where (p_load is null or exists(select 1 from dz_private.published_loads l where l.inquiry_id=i.id and l.public_id=p_load))
 and i.customer_id=auth.uid() and dz_private.confirmed()
 order by q.created_at desc,q.id
 limit 100 offset greatest(p_offset,0);
$$;

create or replace function public.marketplace_customer_offers(p_offset integer default 0)
returns table(id uuid,inquiry_id uuid,reference uuid,carrier text,amount_minor integer,currency text,
 vat text,origin text,destination text,schedule text,conditions text,valid_until date,status text,actionable boolean,profile uuid,insurance_kind text)
language sql stable security definer set search_path='' as $$
 select * from public.marketplace_customer_offers(p_offset,null);
$$;

revoke execute on function public.publish_marketplace_request(uuid,text,text,text,boolean,boolean,text,text,jsonb),
 public.marketplace_load_detail(uuid),public.marketplace_request_access(uuid),public.marketplace_request_links(),
 public.cancel_marketplace_request(uuid),public.marketplace_customer_offers(integer,uuid) from public,anon,authenticated;
grant execute on function public.marketplace_load_detail(uuid) to anon,authenticated;
grant execute on function public.publish_marketplace_request(uuid,text,text,text,boolean,boolean,text,text,jsonb),
 public.marketplace_request_access(uuid),public.marketplace_request_links(),public.cancel_marketplace_request(uuid),
 public.marketplace_customer_offers(integer,uuid) to authenticated;

notify pgrst,'reload schema';
commit;
