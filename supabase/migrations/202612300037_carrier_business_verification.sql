begin;

alter table public.companies
 add column registration_country text check (registration_country ~ '^[A-Z]{2}$'),
 add column registration_number text check (length(btrim(registration_number)) between 1 and 64),
 add column tax_number text check (length(btrim(tax_number)) between 1 and 64),
 add column licence_number text check (length(btrim(licence_number)) between 1 and 100),
 add constraint company_business_identity_complete check (
  num_nonnulls(registration_country,registration_number,tax_number) in (0,3)
 );
alter table public.partner_applications add column business_reviewed_at timestamptz;

create function public.save_carrier_business_application(
 p_name text,p_coverage text,p_services text,p_country text,p_registration_number text,p_tax_number text,
 p_licence_number text default null
) returns void language plpgsql security definer set search_path='' as $$
declare
 applicant uuid:=auth.uid();
 application public.partner_applications%rowtype;
 company public.companies%rowtype;
 country text:=upper(btrim(coalesce(p_country,'')));
 registry text:=btrim(coalesce(p_registration_number,''));
 tax text:=btrim(coalesce(p_tax_number,''));
begin
 if not dz_private.confirmed() then raise exception 'Unavailable' using errcode='42501'; end if;
 if country !~ '^[A-Z]{2}$' or length(registry) not between 1 and 64 or length(tax) not between 1 and 64
  or length(btrim(coalesce(p_name,''))) not between 1 and 160
  or length(btrim(coalesce(p_coverage,''))) not between 1 and 500
  or length(btrim(coalesce(p_services,''))) not between 1 and 500
  or length(btrim(coalesce(p_licence_number,'')))>100
 then raise exception 'Invalid business details' using errcode='22023'; end if;

 -- Serialize first submissions and use the same application-first lock order as review.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('carrier-business:'||applicant::text,0));
 select * into application from public.partner_applications where applicant_id=applicant for update;
 select * into company from public.companies where owner_id=applicant for update;
 if application.state='suspended' or (application.state='approved' and company.registration_country is not null) then
  raise exception 'Business details cannot be changed in this state' using errcode='42501';
 end if;

 if application.id is null then
  insert into public.partner_applications(applicant_id) values(applicant);
 elsif application.state='rejected' then
  update public.partner_applications set state='pending',business_reviewed_at=null where id=application.id;
 end if;

 insert into public.companies(owner_id,name,coverage,services,registration_country,registration_number,tax_number,licence_number)
 values(applicant,btrim(p_name),btrim(p_coverage),btrim(p_services),country,registry,tax,nullif(btrim(p_licence_number),''))
 on conflict(owner_id) do update set name=excluded.name,coverage=excluded.coverage,services=excluded.services,
  registration_country=excluded.registration_country,registration_number=excluded.registration_number,
  tax_number=excluded.tax_number,licence_number=excluded.licence_number;

 if application.id is null or application.state='rejected' or (application.state='pending' and company.registration_country is null) then
  insert into public.notifications(recipient_id,event)
  select user_id,'partner_applied' from public.user_roles where role='admin' and approved;
 end if;
end $$;

create function public.review_carrier_business_application(p_application uuid,p_state text,p_company_updated_at timestamptz default null)
returns void language plpgsql security definer set search_path='' as $$
declare
 applicant uuid;
 company public.companies%rowtype;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 select applicant_id into applicant from public.partner_applications where id=p_application for update;
 if applicant is null then raise exception 'Application unavailable' using errcode='22023'; end if;
 if p_state='approved' then
  if not exists(select 1 from auth.users where id=applicant and email_confirmed_at is not null) then
   raise exception 'Applicant email confirmation required' using errcode='22023';
  end if;
  select * into company from public.companies where owner_id=applicant for update;
  if company.registration_country is null then raise exception 'Business details required' using errcode='22023'; end if;
  if company.updated_at is distinct from p_company_updated_at then
   raise exception 'Business details changed since review' using errcode='40001';
  end if;
 end if;
 perform public.review_partner(p_application,p_state);
 update public.partner_applications set business_reviewed_at=case when p_state='approved' then clock_timestamp() end
 where id=p_application;
end $$;

revoke execute on function public.apply_as_partner(text,text,text),public.review_partner(uuid,text)
 from public,anon,authenticated;
revoke execute on function public.save_carrier_business_application(text,text,text,text,text,text,text),
 public.review_carrier_business_application(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.save_carrier_business_application(text,text,text,text,text,text,text),
 public.review_carrier_business_application(uuid,text,timestamptz) to authenticated;

commit;
