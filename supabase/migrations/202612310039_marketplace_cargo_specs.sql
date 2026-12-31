begin;

-- Store reviewed public specifications apart from submitted private inquiry data.
create function dz_private.marketplace_cargo_specs_valid(p_specs jsonb)
returns boolean language plpgsql immutable set search_path='' as $$
declare item record; value text;
begin
 if jsonb_typeof(p_specs) is distinct from 'object' then return false; end if;
 for item in select key,val from jsonb_each(p_specs) entry(key,val) loop
  value:=item.val#>>'{}';
  if item.key='piece_count' then
   if value is null or value !~ '^[1-9][0-9]{0,3}$' then return false; end if;
  elsif item.key in ('unit_length_cm','unit_width_cm','unit_height_cm') then
   if value is null or value !~ '^[0-9]{1,5}([.][0-9]{1,2})?$' then return false; end if;
   if value::numeric<=0 or value::numeric>10000 then return false; end if;
  elsif item.key in ('pickup_equipment','delivery_equipment') then
   if value is null or value not in ('yes','no','unknown') then return false; end if;
  elsif item.key in ('pickup_access','delivery_access') then
   if value is null or value not in ('limited','appointment','no_truck') then return false; end if;
  else
   return false;
  end if;
 end loop;
 return true;
end $$;
revoke all on function dz_private.marketplace_cargo_specs_valid(jsonb) from public,anon,authenticated,service_role;

alter table dz_private.marketplace_load_details
 add column cargo_specs jsonb not null default '{}'::jsonb
 check(dz_private.marketplace_cargo_specs_valid(cargo_specs));

create or replace function public.publish_marketplace_request(
 p_inquiry uuid,p_category text,p_origin text,p_destination text,p_test boolean,p_published boolean,
 p_pickup text,p_delivery text,p_details jsonb default '{}')
returns uuid language plpgsql security definer set search_path='' as $$
declare load_id uuid; photo text; image bytea; marker integer; images text[]:=array[]::text[];
 summary text:=nullif(btrim(p_details->>'summary'),'');
 specs jsonb:=coalesce(p_details->'cargo_specs','{}'::jsonb);
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable'; end if;
 if jsonb_typeof(p_details) is distinct from 'object' or octet_length(p_details::text)>1050000
  or not dz_private.marketplace_cargo_specs_valid(specs)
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
 -- Serialize publication and requests for customer corrections on the inquiry row.
 if p_published then
  perform 1 from public.transport_inquiries where id=p_inquiry for update;
  if exists(select from dz_private.inquiry_revisions where inquiry_id=p_inquiry and state in ('requested','submitted'))
   then raise exception 'Inquiry update pending' using errcode='55000'; end if;
 end if;
 load_id:=public.publish_marketplace_load(p_inquiry,p_category,p_origin,p_destination,p_test,p_published,p_pickup,p_delivery);
 insert into dz_private.marketplace_load_details as d(inquiry_id,summary,pickup_city,delivery_city,pickup_postal,delivery_postal,length_cm,width_cm,height_cm,
  weight_kg,pickup_date,delivery_date,photos,cargo_specs)
 values(p_inquiry,summary,nullif(btrim(p_details->>'pickup_city'),''),nullif(btrim(p_details->>'delivery_city'),''),upper(nullif(btrim(p_details->>'pickup_postal'),'')),upper(nullif(btrim(p_details->>'delivery_postal'),'')),
  nullif(p_details->>'length_cm','')::numeric,nullif(p_details->>'width_cm','')::numeric,nullif(p_details->>'height_cm','')::numeric,
  nullif(p_details->>'weight_kg','')::numeric,nullif(p_details->>'pickup_date','')::date,nullif(p_details->>'delivery_date','')::date,images,specs)
 on conflict(inquiry_id) do update set summary=excluded.summary,pickup_city=excluded.pickup_city,delivery_city=excluded.delivery_city,pickup_postal=excluded.pickup_postal,delivery_postal=excluded.delivery_postal,
  length_cm=excluded.length_cm,width_cm=excluded.width_cm,height_cm=excluded.height_cm,weight_kg=excluded.weight_kg,
  pickup_date=excluded.pickup_date,delivery_date=excluded.delivery_date,
  cargo_specs=case when p_details?'cargo_specs' then excluded.cargo_specs else d.cargo_specs end,
  photos=case when p_details?'photos' then excluded.photos else d.photos end;
 return load_id;
end $$;

create or replace function public.marketplace_load_detail(p_load uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('category',l.category,'origin_country',l.origin_country,'destination_country',l.destination_country,
  'public_reference',l.public_id,'published_at',l.published_at,'test_data',l.test_data,'published',l.published,'state',dz_private.marketplace_page_state(i.id,i.status::text,l.published,i.archived_at,d.pickup_date),'pickup_place',l.pickup_place,'delivery_place',l.delivery_place,
  'pickup_city',d.pickup_city,'delivery_city',d.delivery_city,'pickup_postal',d.pickup_postal,'delivery_postal',d.delivery_postal,'description',case when access.full then d.summary end,'photos',case when access.full then d.photos end,
  'length_cm',d.length_cm,'width_cm',d.width_cm,'height_cm',d.height_cm,'weight_kg',d.weight_kg,
  'cargo_specs',case when access.full then d.cargo_specs end,
  'pickup_date',d.pickup_date,'delivery_date',d.delivery_date,'profile',p.public_id,
  'my_bid',case when dz_private.has_role('partner') then (select jsonb_build_object('id',q.id,'status',dz_private.marketplace_bid_state(i.id,q.status,q.valid_until),'amount_minor',q.amount_minor,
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
 cross join lateral (select dz_private.marketplace_open(i.id) or dz_private.owns_inquiry(i.id)
  or dz_private.assigned(i.id) or dz_private.has_role('admin') as full) access
 where l.public_id=p_load and (access.full or (dz_private.has_role('partner') and exists(
  select 1 from public.transport_opportunities op join public.transport_quotes q on q.opportunity_id=op.id
  where op.inquiry_id=i.id and op.partner_id=auth.uid() and op.marketplace)));
$$;

commit;
