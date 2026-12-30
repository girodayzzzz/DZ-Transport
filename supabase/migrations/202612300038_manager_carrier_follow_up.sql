begin;

create table dz_private.manager_confirmation_resends (
 id uuid primary key default gen_random_uuid(),
 account_id uuid not null references auth.users on delete cascade,
 manager_id uuid references auth.users on delete set null,
 requested_at timestamptz not null default clock_timestamp(),
 state text not null default 'pending' check (state in ('pending','accepted','failed'))
);
create index on dz_private.manager_confirmation_resends(account_id,requested_at desc);
create index on dz_private.manager_confirmation_resends(manager_id,requested_at desc);

create table dz_private.carrier_data_requests (
 account_id uuid primary key references auth.users on delete cascade,
 request_id uuid not null,
 fields text[] not null,
 note text not null,
 requested_at timestamptz not null default clock_timestamp(),
 submitted_at timestamptz
);

alter table dz_private.manager_confirmation_resends enable row level security;
alter table dz_private.carrier_data_requests enable row level security;
revoke all on dz_private.manager_confirmation_resends,dz_private.carrier_data_requests from public,anon,authenticated;

create function public.manager_begin_confirmation_resend(p_account uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare recipient text; resend_id uuid;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 select email into recipient from auth.users
 where id=p_account and email_confirmed_at is null and not coalesce(is_anonymous,false);
 if nullif(recipient,'') is null then return jsonb_build_object('state','unavailable'); end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmation-manager:'||auth.uid()::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('confirmation-account:'||p_account::text,0));
 if exists(select 1 from dz_private.manager_confirmation_resends where account_id=p_account
   and requested_at>clock_timestamp()-interval '5 minutes')
  or (select count(*) from dz_private.manager_confirmation_resends where manager_id=auth.uid()
   and requested_at>clock_timestamp()-interval '1 hour')>=20
 then return jsonb_build_object('state','limited'); end if;

 insert into dz_private.manager_confirmation_resends(account_id,manager_id) values(p_account,auth.uid())
 returning id into resend_id;
 return jsonb_build_object('state','pending','id',resend_id,'email',recipient);
end $$;

create function public.finish_manager_confirmation_resend(p_id uuid,p_accepted boolean)
returns void language sql security definer set search_path='' as $$
 update dz_private.manager_confirmation_resends set state=case when p_accepted then 'accepted' else 'failed' end
 where id=p_id and state='pending'
$$;

create function public.manager_carrier_follow_up_status(p_account uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable' using errcode='42501'; end if;
 return jsonb_build_object(
  'resend',(select jsonb_build_object('requested_at',requested_at,'state',state)
   from dz_private.manager_confirmation_resends where account_id=p_account order by requested_at desc,id desc limit 1),
  'request',(select jsonb_build_object('fields',fields,'note',note,'requested_at',requested_at,'submitted_at',submitted_at)
   from dz_private.carrier_data_requests where account_id=p_account)
 );
end $$;

create function public.manager_request_carrier_data(
 p_account uuid,p_request uuid,p_fields text[],p_note text,p_message text,p_language text
) returns boolean language plpgsql security definer set search_path='' as $$
declare previous dz_private.carrier_data_requests%rowtype;
 path text:=case p_language when 'en' then '/en/account/' when 'de' then '/de/konto/' else '/racun/' end;
begin
 if not dz_private.has_role('admin') or p_account is null or p_account=auth.uid() then
  raise exception 'Unavailable' using errcode='42501';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('carrier-business:'||p_account::text,0));
 perform 1 from public.partner_applications where applicant_id=p_account for update;
 if not exists(
  select 1 from auth.users u left join public.partner_applications a on a.applicant_id=u.id
  left join public.companies c on c.owner_id=u.id
  where u.id=p_account and u.email_confirmed_at is not null
   and (a.id is not null or u.raw_user_meta_data->>'dz_signup_intent'='carrier')
   and (a.state is null or a.state in ('pending','rejected') or a.state='approved' and c.registration_country is null)
 ) then raise exception 'Unavailable' using errcode='42501'; end if;
 if p_request is null or coalesce(cardinality(p_fields),0) not between 1 and 7 or array_position(p_fields,null) is not null
  or not (p_fields <@ array['name','registration_country','registration_number','tax_number','licence_number','services','coverage'])
  or length(btrim(coalesce(p_note,'')))>600 or length(btrim(coalesce(p_message,''))) not between 1 and 1400
 then raise exception 'Invalid data request' using errcode='22023'; end if;

 select * into previous from dz_private.carrier_data_requests where account_id=p_account;
 if previous.request_id=p_request or exists(
  select 1 from dz_private.manager_messages where account_id=p_account and sender_id=auth.uid() and request_id=p_request
 ) then return true; end if;
 if previous.requested_at>clock_timestamp()-interval '5 minutes' then return false; end if;

 perform public.manager_message_send(p_account,p_request,
  btrim(p_message)||E'\n\nhttps://dz-transport.eu'||path||'#my-carrier-application',false);
 insert into dz_private.carrier_data_requests(account_id,request_id,fields,note)
 values(p_account,p_request,p_fields,btrim(coalesce(p_note,'')))
 on conflict(account_id) do update set request_id=excluded.request_id,fields=excluded.fields,note=excluded.note,
  requested_at=excluded.requested_at,submitted_at=null;
 return true;
end $$;

create function public.my_carrier_data_request() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('fields',r.fields,'note',r.note,'requested_at',r.requested_at)
 from dz_private.carrier_data_requests r left join public.partner_applications a on a.applicant_id=r.account_id
 where r.account_id=auth.uid() and dz_private.confirmed() and r.submitted_at is null
  and (a.state is null or a.state in ('pending','rejected') or a.state='approved' and not exists(
   select 1 from public.companies c where c.owner_id=r.account_id and c.registration_country is not null
  ))
$$;

create function dz_private.mark_carrier_data_submitted() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.owner_id=auth.uid() and new.registration_country is not null then
  update dz_private.carrier_data_requests set submitted_at=clock_timestamp()
  where account_id=new.owner_id and submitted_at is null;
 end if;
 return null;
end $$;

create trigger mark_carrier_data_submitted after insert or update of registration_country,registration_number,tax_number
 on public.companies for each row execute function dz_private.mark_carrier_data_submitted();

revoke all on function dz_private.mark_carrier_data_submitted() from public,anon,authenticated;
revoke all on function public.manager_begin_confirmation_resend(uuid),public.finish_manager_confirmation_resend(uuid,boolean),
 public.manager_carrier_follow_up_status(uuid),public.manager_request_carrier_data(uuid,uuid,text[],text,text,text),
 public.my_carrier_data_request() from public,anon,authenticated;
grant execute on function public.manager_begin_confirmation_resend(uuid),public.manager_carrier_follow_up_status(uuid),
 public.manager_request_carrier_data(uuid,uuid,text[],text,text,text),public.my_carrier_data_request() to authenticated;
grant execute on function public.finish_manager_confirmation_resend(uuid,boolean) to service_role;
commit;
