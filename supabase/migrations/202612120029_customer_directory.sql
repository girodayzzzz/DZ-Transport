begin;

alter table public.profiles add column contact_phone text
 check (contact_phone ~ '^\+[1-9][0-9]{6,14}$');

create function public.save_customer_contact(p_name text,p_phone text,p_business_name text)
returns void language plpgsql security definer set search_path='' as $$
declare normalized_phone text:=nullif(regexp_replace(btrim(p_phone),'[ ()-]','','g'),'');
begin
 if not dz_private.confirmed() then
  raise exception 'Unavailable' using errcode='42501';
 end if;
 if p_name is null or length(btrim(p_name))>120 or
    (normalized_phone is not null and normalized_phone !~ '^\+[1-9][0-9]{6,14}$') or
    length(btrim(p_business_name))>160 then
  raise exception 'Invalid contact' using errcode='22023';
 end if;
 insert into public.profiles(id,display_name,contact_phone)
 values(auth.uid(),btrim(p_name),normalized_phone)
 on conflict(id) do update set display_name=excluded.display_name,contact_phone=excluded.contact_phone,
  business_name=case when profiles.account_type='business_customer' then
   coalesce(nullif(btrim(p_business_name),''),profiles.business_name) end;
end $$;

create function public.manager_customer_directory(
 p_search text default '',p_state text default 'all',p_activity text default 'all',
 p_offset integer default 0,p_limit integer default 21
)
returns table(id uuid,display_name text,email text,email_confirmed boolean,registered_at timestamptz,
 contact_phone text,business_name text,account_type text,has_inquiries boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
 if not dz_private.has_role('admin') then
  raise exception 'Unavailable' using errcode='42501';
 end if;
 return query
 select u.id,p.display_name,u.email::text,u.email_confirmed_at is not null,u.created_at,
  coalesce(p.contact_phone,nullif(u.phone::text,'')),p.business_name,p.account_type,activity.has_inquiries
 from auth.users u
 left join public.profiles p on p.id=u.id
 cross join lateral (
  select exists(select 1 from public.transport_inquiries i where i.customer_id=u.id) as has_inquiries,
   exists(select 1 from public.transport_inquiries i where i.customer_id=u.id
    and i.archived_at is null and i.status not in ('completed','cancelled')) as active
 ) activity
 where not coalesce(u.is_anonymous,false)
  and (activity.has_inquiries or p.account_type is not null or u.raw_user_meta_data->>'dz_signup_intent'='customer'
   or (coalesce(u.raw_user_meta_data->>'dz_signup_intent','')<>'carrier'
    and not exists(select 1 from public.user_roles r where r.user_id=u.id and r.role in ('partner','operator','admin'))
    and not exists(select 1 from public.partner_applications pa where pa.applicant_id=u.id)))
  and (p_state='all' or p_state='confirmed' and u.email_confirmed_at is not null
   or p_state='unconfirmed' and u.email_confirmed_at is null)
  and (p_activity='all' or p_activity='active' and activity.active
   or p_activity='no_inquiries' and not activity.has_inquiries
   or p_activity='past' and activity.has_inquiries and not activity.active)
  and (term='' or strpos(lower(coalesce(u.email,'')),term)>0
   or strpos(lower(coalesce(p.display_name,'')),term)>0
   or strpos(lower(coalesce(p.business_name,'')),term)>0
   or strpos(coalesce(p.contact_phone,u.phone::text,''),term)>0)
 order by u.created_at desc nulls last,u.id desc
 limit greatest(1,least(coalesce(p_limit,21),51)) offset greatest(coalesce(p_offset,0),0);
end $$;

revoke execute on function public.save_customer_contact(text,text,text),
 public.manager_customer_directory(text,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.save_customer_contact(text,text,text),
 public.manager_customer_directory(text,text,text,integer,integer) to authenticated;
commit;
