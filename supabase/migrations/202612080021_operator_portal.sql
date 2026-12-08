begin;

alter table public.user_roles drop constraint user_roles_role_check,
 add constraint user_roles_role_check check(role in ('partner','admin','operator'));

create table dz_private.operator_codes (
 operator_id uuid primary key references auth.users on delete cascade,
 code uuid not null unique default gen_random_uuid()
);
create table dz_private.operator_contacts (
 id uuid primary key default gen_random_uuid(),
 operator_id uuid not null references auth.users on delete cascade,
 kind text not null check(kind in ('customer','carrier')),
 name text not null check(length(name) between 1 and 120),
 email text not null check(length(email) between 3 and 254),
 note text not null default '' check(length(note)<=2000),
 next_contact date,
 account_id uuid references auth.users on delete set null,
 created_at timestamptz not null default now(),
 unique(operator_id,kind,email)
);
create table dz_private.operator_invitations (
 token uuid primary key default gen_random_uuid(),
 contact_id uuid not null references dz_private.operator_contacts on delete cascade,
 language text not null check(language in ('sl','en','de')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 consumed_at timestamptz
);
create index on dz_private.operator_invitations(contact_id,created_at desc);
create table dz_private.operator_signup (
 account_id uuid primary key references auth.users on delete cascade,
 operator_id uuid not null references auth.users on delete cascade,
 token uuid references dz_private.operator_invitations on delete cascade,
 kind text not null check(kind in ('customer','carrier')),
 email text not null
);
create table dz_private.operator_attribution (
 account_id uuid primary key references auth.users on delete cascade,
 operator_id uuid not null references auth.users on delete restrict,
 kind text not null check(kind in ('customer','carrier')),
 source text not null check(source in ('link','invitation','correction')),
 attributed_at timestamptz not null default now()
);
create index on dz_private.operator_attribution(operator_id,attributed_at desc);
create table dz_private.operator_support (
 account_id uuid primary key references auth.users on delete cascade,
 operator_id uuid references auth.users on delete set null,
 next_task text not null default '' check(length(next_task)<=500),
 note text not null default '' check(length(note)<=2000),
 state text not null default 'open' check(state in ('open','escalated','closed')),
 updated_at timestamptz not null default now()
);
create index on dz_private.operator_support(operator_id);
create table dz_private.operator_support_messages (
 id bigint generated always as identity primary key,
 account_id uuid not null references dz_private.operator_support on delete cascade,
 sender_id uuid references auth.users on delete set null,
 sender_role text not null check(sender_role in ('account','operator','admin')),
 request_id uuid not null,
 body text not null check(length(body) between 1 and 3000),
 created_at timestamptz not null default clock_timestamp(),
 unique(account_id,sender_id,request_id)
);
create index on dz_private.operator_support_messages(account_id,id desc);
create table dz_private.operator_support_reads (
 account_id uuid not null references dz_private.operator_support on delete cascade,
 reader_id uuid not null references auth.users on delete cascade,
 last_id bigint not null,
 primary key(account_id,reader_id)
);
create table dz_private.operator_audit (
 id bigint generated always as identity primary key,
 actor_id uuid references auth.users on delete set null,
 record_id uuid not null,
 action text not null,
 reason text not null check(length(reason) between 3 and 500),
 previous jsonb,
 current_value jsonb,
 created_at timestamptz not null default now()
);

do $$
declare relation text;
begin
 foreach relation in array array['operator_codes','operator_contacts','operator_invitations','operator_signup',
 'operator_attribution','operator_support','operator_support_messages','operator_support_reads','operator_audit'] loop
  execute format('alter table dz_private.%I enable row level security', relation);
  execute format('revoke all on dz_private.%I from public,anon,authenticated', relation);
 end loop;
end $$;

create function public.operator_set_role(p_operator uuid,p_approved boolean,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not dz_private.has_role('admin') or p_approved is null or not exists(
  select 1 from auth.users where id=p_operator and email_confirmed_at is not null
 ) then raise exception 'Unavailable'; end if;
 insert into dz_private.operator_audit(actor_id,record_id,action,reason,current_value)
 values(auth.uid(),p_operator,'role',btrim(p_reason),to_jsonb(p_approved));
 insert into public.user_roles(user_id,role,approved) values(p_operator,'operator',p_approved)
 on conflict(user_id,role) do update set approved=excluded.approved;
 if p_approved then
  insert into dz_private.operator_codes(operator_id) values(p_operator) on conflict do nothing;
 else
  insert into dz_private.operator_audit(actor_id,record_id,action,reason,previous)
  select auth.uid(),account_id,'support_owner',btrim(p_reason),to_jsonb(p_operator)
  from dz_private.operator_support where operator_id=p_operator;
  update dz_private.operator_support set operator_id=null,
   state=case when state='closed' then state else 'escalated' end,updated_at=clock_timestamp()
  where operator_id=p_operator;
 end if;
end $$;

create function public.operator_set_owner(p_account uuid,p_operator uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare prior uuid;
begin
 if not dz_private.has_role('admin') or p_account is null or p_account=p_operator
  or not exists(select 1 from auth.users where id=p_account and email_confirmed_at is not null)
  or (p_operator is not null and not exists(select 1 from public.user_roles where user_id=p_operator and role='operator' and approved))
 then raise exception 'Unavailable'; end if;
 perform 1 from auth.users where id=p_account for update;
 select operator_id into prior from dz_private.operator_support where account_id=p_account;
 insert into dz_private.operator_audit(actor_id,record_id,action,reason,previous,current_value)
 values(auth.uid(),p_account,'support_owner',btrim(p_reason),to_jsonb(prior),to_jsonb(p_operator));
 insert into dz_private.operator_support(account_id,operator_id,state)
 values(p_account,p_operator,case when p_operator is null then 'escalated' else 'open' end)
 on conflict(account_id) do update set operator_id=excluded.operator_id,updated_at=now(),
 state=case when excluded.operator_id is null and operator_support.state<>'closed' then 'escalated'
  else operator_support.state end,
 note=case when operator_support.operator_id is distinct from excluded.operator_id then '' else operator_support.note end,
 next_task=case when operator_support.operator_id is distinct from excluded.operator_id then '' else operator_support.next_task end;
end $$;

create function public.operator_correct_attribution(p_account uuid,p_operator uuid,p_reason text) returns void
language plpgsql security definer set search_path='' as $$
declare prior uuid;
begin
 if not dz_private.has_role('admin') or p_account=p_operator or not exists(
  select 1 from public.user_roles where user_id=p_operator and role='operator' and approved
 ) then raise exception 'Unavailable'; end if;
 select operator_id into prior from dz_private.operator_attribution where account_id=p_account for update;
 if not found then raise exception 'Unavailable'; end if;
 insert into dz_private.operator_audit(actor_id,record_id,action,reason,previous,current_value)
 values(auth.uid(),p_account,'attribution',btrim(p_reason),to_jsonb(prior),to_jsonb(p_operator));
 update dz_private.operator_attribution set operator_id=p_operator, source='correction' where account_id=p_account;
end $$;

create function public.operator_save_contact(p_id uuid,p_kind text,p_name text,p_email text,p_note text,p_next date) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not dz_private.has_role('operator') then raise exception 'Unavailable'; end if;
 if p_id is null then
  if p_email is null or lower(btrim(p_email)) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Invalid email'; end if;
  insert into dz_private.operator_contacts(operator_id,kind,name,email,note,next_contact)
  values(auth.uid(),p_kind,btrim(p_name),lower(btrim(p_email)),coalesce(btrim(p_note),''),p_next)
  on conflict(operator_id,kind,email) do update set name=excluded.name,note=excluded.note,next_contact=excluded.next_contact
  where operator_contacts.account_id is null or exists(select 1 from dz_private.operator_support s
   where s.account_id=operator_contacts.account_id and s.operator_id=auth.uid())
  returning id into result;
 else
  update dz_private.operator_contacts c set name=btrim(p_name),note=coalesce(btrim(p_note),''),next_contact=p_next
  where id=p_id and operator_id=auth.uid() and (account_id is null or exists(
   select 1 from dz_private.operator_support s where s.account_id=c.account_id and s.operator_id=auth.uid()))
  returning id into result;
 end if;
 if result is null then raise exception 'Unavailable'; end if;
 return result;
end $$;

create function public.operator_issue_invitation(p_contact uuid,p_language text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare contact dz_private.operator_contacts; invitation dz_private.operator_invitations;
begin
 if not dz_private.has_role('operator') then raise exception 'Unavailable'; end if;
 perform 1 from dz_private.operator_codes where operator_id=auth.uid() for update;
 select * into contact from dz_private.operator_contacts where id=p_contact and operator_id=auth.uid() and account_id is null for update;
 if not found then raise exception 'Unavailable'; end if;
 select * into invitation from dz_private.operator_invitations where contact_id=p_contact
 and consumed_at is null and expires_at>now() order by created_at desc limit 1;
 if not found then
  if (select count(*) from dz_private.operator_invitations i join dz_private.operator_contacts c on c.id=i.contact_id
      where c.operator_id=auth.uid() and i.created_at>now()-interval '1 day')>=25 then raise exception 'Invitation limit'; end if;
  insert into dz_private.operator_invitations(contact_id,language,expires_at) values(p_contact,p_language,now()+interval '7 days') returning * into invitation;
 end if;
 return jsonb_build_object('token',invitation.token,'email',contact.email,'kind',contact.kind,'language',invitation.language);
end $$;

-- Snapshot the referral only on creation. Later edits to user metadata cannot affect it.
create function dz_private.operator_register() returns trigger
language plpgsql security definer set search_path='' as $$
declare candidate dz_private.operator_signup; invitation uuid; selected_operator uuid; selected_kind text; selected_contact uuid;
declare metadata jsonb;
begin
 if tg_op='INSERT' then
  metadata:=coalesce(new.raw_user_meta_data,'{}'::jsonb);
  if coalesce(metadata->>'dz_operator_invite','') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
   select i.token,c.operator_id,c.kind into invitation,selected_operator,selected_kind
   from dz_private.operator_invitations i join dz_private.operator_contacts c on c.id=i.contact_id
   join public.user_roles r on r.user_id=c.operator_id and r.role='operator' and r.approved
   where i.token=(metadata->>'dz_operator_invite')::uuid and i.expires_at>now() and i.consumed_at is null
    and c.account_id is null and c.email=lower(btrim(new.email));
  end if;
  if selected_operator is null and coalesce(metadata->>'dz_operator_ref','') ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
   select c.operator_id into selected_operator from dz_private.operator_codes c join public.user_roles r
    on r.user_id=c.operator_id and r.role='operator' and r.approved
   where c.code=(metadata->>'dz_operator_ref')::uuid;
   selected_kind:=case when metadata->>'dz_signup_intent'='carrier' then 'carrier' else 'customer' end;
  end if;
  if selected_operator is not null then
   insert into dz_private.operator_signup values(new.id,selected_operator,invitation,selected_kind,lower(btrim(new.email)));
  end if;
 end if;
 if new.email_confirmed_at is null then return new; end if;
 delete from dz_private.operator_signup where account_id=new.id returning * into candidate;
 if not found or candidate.email is distinct from lower(btrim(new.email)) or not exists(
  select 1 from public.user_roles where user_id=candidate.operator_id and role='operator' and approved
 ) then return new; end if;
 if candidate.token is not null then
  update dz_private.operator_invitations set consumed_at=now()
  where token=candidate.token and consumed_at is null and expires_at>now()
  returning contact_id into selected_contact;
  if not found then return new; end if;
 else
  select id into selected_contact from dz_private.operator_contacts where operator_id=candidate.operator_id
   and email=candidate.email and kind=candidate.kind and account_id is null;
 end if;
 insert into dz_private.operator_attribution(account_id,operator_id,kind,source)
 values(new.id,candidate.operator_id,candidate.kind,case when candidate.token is null then 'link' else 'invitation' end)
 on conflict do nothing;
 if found then
  update dz_private.operator_contacts set account_id=new.id where id=selected_contact and account_id is null;
  insert into dz_private.operator_support(account_id,operator_id) values(new.id,candidate.operator_id) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger operator_signup after insert or update of email_confirmed_at on auth.users
 for each row execute function dz_private.operator_register();

create function dz_private.operator_support_role(p_account uuid) returns text
language sql stable security definer set search_path='' as $$
 select case when s.account_id=auth.uid() and dz_private.confirmed() then 'account'
  when s.operator_id=auth.uid() and dz_private.has_role('operator') then 'operator'
  when s.state='escalated' and dz_private.has_role('admin') then 'admin' end
 from dz_private.operator_support s where s.account_id=p_account
$$;

create function public.operator_support_threads(p_self boolean default false) returns table(
 account_id uuid, operator_id uuid, name text, state text, next_task text, note text, unread bigint, updated_at timestamptz
) language sql stable security definer set search_path='' as $$
 select s.account_id,case when perspective.role<>'account' then s.operator_id end,coalesce(nullif(p.display_name,''),u.email),s.state,
  case when perspective.role<>'account' then s.next_task end,
  case when perspective.role<>'account' then s.note end,
  (select count(*) from dz_private.operator_support_messages m
   where m.account_id=s.account_id and m.sender_id is distinct from auth.uid() and m.id>coalesce(r.last_id,0)),s.updated_at
 from dz_private.operator_support s
 join auth.users u on u.id=s.account_id
 left join public.profiles p on p.id=s.account_id
 left join dz_private.operator_support_reads r on r.account_id=s.account_id and r.reader_id=auth.uid()
 cross join lateral (select dz_private.operator_support_role(s.account_id) role) perspective
 where perspective.role is not null and (not p_self or perspective.role='account') order by s.updated_at desc,s.account_id limit 200
$$;

create function public.operator_support_messages(p_account uuid,p_before bigint default null)
returns table(id bigint,sender_role text,mine boolean,body text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select m.id,m.sender_role,m.sender_id=auth.uid(),m.body,m.created_at from dz_private.operator_support_messages m
 where m.account_id=p_account and (p_before is null or m.id<p_before)
  and dz_private.operator_support_role(p_account) is not null
 order by m.id desc limit 50
$$;
create function public.operator_support_read(p_account uuid,p_last bigint) returns void
language sql security definer set search_path='' as $$
 insert into dz_private.operator_support_reads(account_id,reader_id,last_id)
 select p_account,auth.uid(),m.id from dz_private.operator_support_messages m
 where m.id=p_last and m.account_id=p_account and dz_private.operator_support_role(p_account) is not null
 on conflict(account_id,reader_id) do update set last_id=greatest(operator_support_reads.last_id,excluded.last_id)
$$;
create function public.operator_support_send(p_account uuid,p_request uuid,p_body text) returns void
language plpgsql security definer set search_path='' as $$
declare perspective text;
begin
 perform 1 from dz_private.operator_support where account_id=p_account and state<>'closed' for update;
 if not found then raise exception 'Unavailable'; end if;
 perspective:=dz_private.operator_support_role(p_account);
 if perspective is null then raise exception 'Unavailable'; end if;
 insert into dz_private.operator_support_messages(account_id,sender_id,sender_role,request_id,body)
 values(p_account,auth.uid(),perspective,p_request,btrim(p_body)) on conflict(account_id,sender_id,request_id) do nothing;
 if found then update dz_private.operator_support set updated_at=clock_timestamp() where account_id=p_account; end if;
end $$;
create function public.operator_support_update(p_account uuid,p_state text,p_task text,p_note text) returns void
language plpgsql security definer set search_path='' as $$
declare perspective text;
begin
 perform 1 from dz_private.operator_support where account_id=p_account for update;
 perspective:=dz_private.operator_support_role(p_account);
 if perspective is null or perspective='account' or (perspective='operator' and (p_state='closed' or exists(
  select from dz_private.operator_support where account_id=p_account and state='escalated' and p_state<>'escalated'
 ))) then raise exception 'Unavailable'; end if;
 update dz_private.operator_support set state=p_state,next_task=btrim(p_task),note=btrim(p_note),updated_at=clock_timestamp()
 where account_id=p_account;
end $$;

create function public.operator_workspace(p_search text default '',p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare manager boolean:=dz_private.has_role('admin'); result jsonb;
begin
 if not manager and not dz_private.has_role('operator') then raise exception 'Unavailable'; end if;
 select jsonb_build_object(
 'code',(select code from dz_private.operator_codes where operator_id=auth.uid()),
 'totals',jsonb_build_object(
  'due',(select count(*) from dz_private.operator_contacts c
   where c.next_contact<=(now() at time zone 'Europe/Ljubljana')::date and (manager or (
    c.operator_id=auth.uid() and (c.account_id is null or exists(select from dz_private.operator_support s
     where s.account_id=c.account_id and s.operator_id=auth.uid()))))),
  'unverified',(select count(*) from dz_private.operator_signup p where manager or p.operator_id=auth.uid()),
  'acquired',(select count(*) from dz_private.operator_attribution p where manager or p.operator_id=auth.uid()),
  'open',(select count(*) from dz_private.operator_support s where s.state<>'closed'
   and dz_private.operator_support_role(s.account_id) in ('operator','admin')),
  'unread',(select count(*) from dz_private.operator_support_messages m
   left join dz_private.operator_support_reads r on r.reader_id=auth.uid() and r.account_id=m.account_id
   where m.sender_id is distinct from auth.uid() and m.id>coalesce(r.last_id,0)
    and dz_private.operator_support_role(m.account_id) in ('operator','admin'))
 ),
 'contacts',coalesce((select jsonb_agg(q) from (
  select c.id,c.operator_id,c.kind,c.name,c.email,c.note,c.next_contact,c.account_id,
   case when c.account_id is not null then 'registered'
    when exists(select from dz_private.operator_signup p where p.operator_id=c.operator_id and p.kind=c.kind and p.email=c.email)
    then 'awaiting_confirmation'
    when exists(select from dz_private.operator_invitations i where i.contact_id=c.id and i.expires_at>now() and i.consumed_at is null) then 'invited'
    else 'lead' end stage
  from dz_private.operator_contacts c
  where (manager or (c.operator_id=auth.uid() and (c.account_id is null or exists(
   select 1 from dz_private.operator_support s where s.account_id=c.account_id and s.operator_id=auth.uid()))))
   and (p_kind is null or c.kind=p_kind)
   and (p_search='' or strpos(lower(c.name||' '||c.email),lower(p_search))>0)
  order by c.next_contact nulls last,c.created_at desc limit 200) q),'[]'::jsonb),
 'accounts',coalesce((select jsonb_agg(q) from (
  select s.account_id,s.operator_id,coalesce(nullif(p.display_name,''),u.email) name,
   a.operator_id acquired_by,a.kind,pa.state carrier_state,
   (p.onboarding_completed_at is not null or pa.state='approved' or i.status is not null) activated,
   i.status inquiry_status,i.reference inquiry_reference,t.status transport_status,t.reference transport_reference
  from dz_private.operator_support s
  join auth.users u on u.id=s.account_id
  left join public.profiles p on p.id=s.account_id
  left join dz_private.operator_attribution a on a.account_id=s.account_id
  left join public.partner_applications pa on pa.applicant_id=s.account_id
  left join lateral (select status,reference from public.transport_inquiries where customer_id=s.account_id and archived_at is null
   order by created_at desc limit 1) i on true
  left join lateral (select q.status,q.reference from public.transport_inquiries q
   where q.status not in ('completed','cancelled') and exists(select from public.transport_orders o
    left join public.transport_assignments x on x.order_id=o.id
    where o.inquiry_id=q.id and (q.customer_id=s.account_id or x.partner_id=s.account_id))
   order by q.updated_at desc limit 1) t on true
  where (manager or s.operator_id=auth.uid())
   and (p_kind is null or a.kind=p_kind)
   and (p_search='' or strpos(lower(coalesce(p.display_name,'')||' '||u.email),lower(p_search))>0)
  order by s.updated_at desc limit 200) q),'[]'::jsonb),
 'acquisitions',coalesce((select jsonb_agg(q) from (
   select account_id,operator_id,kind,source,attributed_at from dz_private.operator_attribution
   where manager or operator_id=auth.uid() order by attributed_at desc limit 200
  ) q),'[]'::jsonb),
 'operators',case when manager then coalesce((
  select jsonb_agg(jsonb_build_object('id',r.user_id,'approved',r.approved,'name',coalesce(nullif(p.display_name,''),u.email))
    order by r.approved desc,u.email)
  from public.user_roles r join auth.users u on u.id=r.user_id left join public.profiles p on p.id=r.user_id
  where r.role='operator'),'[]'::jsonb) else '[]'::jsonb end
 ) into result;
 return result;
end $$;

create function public.operator_admin_find_account(p_email text) returns table(id uuid,name text)
language sql stable security definer set search_path='' as $$
 select u.id,coalesce(nullif(p.display_name,''),u.email) from auth.users u left join public.profiles p on p.id=u.id
 where dz_private.has_role('admin') and u.email_confirmed_at is not null and lower(u.email)=lower(btrim(p_email)) limit 1
$$;

create function public.operator_audit_log() returns table(record_id uuid,action text,reason text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select a.record_id,a.action,a.reason,a.created_at from dz_private.operator_audit a
 where dz_private.has_role('admin') order by a.id desc limit 100
$$;
revoke execute on function public.operator_audit_log() from public,anon,authenticated;
grant execute on function public.operator_audit_log() to authenticated;

revoke execute on function dz_private.operator_register(),dz_private.operator_support_role(uuid) from public,anon,authenticated;
revoke execute on function public.operator_set_role(uuid,boolean,text),public.operator_set_owner(uuid,uuid,text),
 public.operator_correct_attribution(uuid,uuid,text),public.operator_save_contact(uuid,text,text,text,text,date),
 public.operator_issue_invitation(uuid,text),public.operator_support_threads(boolean),public.operator_support_messages(uuid,bigint),
 public.operator_support_read(uuid,bigint),public.operator_support_send(uuid,uuid,text),public.operator_support_update(uuid,text,text,text),
 public.operator_workspace(text,text),public.operator_admin_find_account(text) from public,anon,authenticated;
grant execute on function public.operator_set_role(uuid,boolean,text),public.operator_set_owner(uuid,uuid,text),
 public.operator_correct_attribution(uuid,uuid,text),public.operator_save_contact(uuid,text,text,text,text,date),
 public.operator_issue_invitation(uuid,text),public.operator_support_threads(boolean),public.operator_support_messages(uuid,bigint),
 public.operator_support_read(uuid,bigint),public.operator_support_send(uuid,uuid,text),public.operator_support_update(uuid,text,text,text),
 public.operator_workspace(text,text),public.operator_admin_find_account(text) to authenticated;
commit;
