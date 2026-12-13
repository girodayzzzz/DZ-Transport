begin;

-- All dashboard data remains read-only. A dual-role account gets only its own carrier payments.
create function public.carrier_transaction_page(
 p_reference text default '', p_from date default null, p_to date default null,
 p_state text default 'all', p_offset integer default 0, p_limit integer default 21
)
returns table(payment public.transport_payments, transport_reference text, transport_state text)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(left(btrim(coalesce(p_reference,'')),120));
begin
 if not dz_private.has_role('partner') or not public.v8_available() then
  raise exception 'Unavailable' using errcode='42501';
 end if;
 return query
 select p,coalesce(g.client_reference,i.reference::text),i.status::text
 from public.transport_payments p
 join public.transport_inquiries i on i.id=p.inquiry_id
 left join dz_private.guest_receipts g on g.inquiry_id=i.id
 where p.partner_id=auth.uid()
   and (p_from is null or p.created_at>=p_from::timestamp at time zone 'Europe/Ljubljana')
   and (p_to is null or p.created_at<(p_to+1)::timestamp at time zone 'Europe/Ljubljana')
   and (p_state='all' or p.state=p_state or p_state='cancelled' and i.status='cancelled')
   and (term='' or strpos(lower(i.reference::text),term)>0 or strpos(lower(coalesce(g.client_reference,'')),term)>0)
 order by p.created_at desc,p.id desc
 limit greatest(1,least(coalesce(p_limit,21),51)) offset greatest(coalesce(p_offset,0),0);
end $$;

create function public.carrier_workspace_invoice(p_payment uuid,p_content text)
returns text language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.has_role('partner') or not exists (
  select 1 from public.transport_payments p where p.id=p_payment and p.partner_id=auth.uid()
 ) then raise exception 'Unavailable' using errcode='42501'; end if;
 return public.v8_transport_invoice(p_payment,p_content);
end $$;

create function public.manager_user_directory(
 p_search text default '',p_state text default 'all',p_role text default 'all',
 p_application text default 'all',p_offset integer default 0,p_limit integer default 21
)
returns table(id uuid,display_name text,email text,email_confirmed boolean,registered_at timestamptz,
 contact_phone text,business_name text,roles text[],application_state text,application_id uuid,has_support boolean)
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(left(btrim(coalesce(p_search,'')),120));
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 return query
 select u.id,p.display_name,u.email::text,u.email_confirmed_at is not null,u.created_at,
  coalesce(p.contact_phone,nullif(u.phone::text,'')),coalesce(p.business_name,c.name),r.roles,
  coalesce(a.state,case when r.approved_partner then 'approved' end),a.id,
  exists(select 1 from dz_private.operator_support s where s.account_id=u.id)
 from auth.users u
 left join public.profiles p on p.id=u.id
 left join public.companies c on c.owner_id=u.id
 left join public.partner_applications a on a.applicant_id=u.id
 cross join lateral (
  select array(select role_name from (
   select ur.role as role_name from public.user_roles ur where ur.user_id=u.id and ur.approved
   union
   select 'partner' where a.id is not null or u.raw_user_meta_data->>'dz_signup_intent'='carrier'
   union
   select 'customer' where p.account_type is not null or u.raw_user_meta_data->>'dz_signup_intent'='customer'
    or exists(select 1 from public.transport_inquiries i where i.customer_id=u.id)
    or (a.id is null and coalesce(u.raw_user_meta_data->>'dz_signup_intent','')<>'carrier'
     and not exists(select 1 from public.user_roles ur where ur.user_id=u.id))
  ) role_names order by role_name) as roles,
  exists(select 1 from public.user_roles ur where ur.user_id=u.id and ur.role='partner' and ur.approved) as approved_partner
 ) r
 where not coalesce(u.is_anonymous,false)
  and (p_state='all' or p_state='confirmed' and u.email_confirmed_at is not null
   or p_state='unconfirmed' and u.email_confirmed_at is null)
  and (p_role='all' or p_role=any(r.roles))
  and (p_application='all' or p_application=coalesce(a.state,case when r.approved_partner then 'approved' end,'none'))
  and (term='' or strpos(lower(coalesce(u.email,'')),term)>0
   or strpos(lower(coalesce(p.display_name,'')),term)>0
   or strpos(lower(coalesce(p.business_name,c.name,'')),term)>0
   or strpos(coalesce(p.contact_phone,u.phone::text,''),term)>0)
 order by u.created_at desc nulls last,u.id desc
 limit greatest(1,least(coalesce(p_limit,21),51)) offset greatest(coalesce(p_offset,0),0);
end $$;

revoke execute on function public.carrier_transaction_page(text,date,date,text,integer,integer),
 public.carrier_workspace_invoice(uuid,text),public.manager_user_directory(text,text,text,text,integer,integer)
 from public,anon,authenticated;
grant execute on function public.carrier_transaction_page(text,date,date,text,integer,integer),
 public.carrier_workspace_invoice(uuid,text),public.manager_user_directory(text,text,text,text,integer,integer)
 to authenticated;
commit;
