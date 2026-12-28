create table dz_private.manager_messages (
 id bigint generated always as identity primary key,
 account_id uuid not null references auth.users on delete cascade,
 sender_id uuid references auth.users on delete set null,
 from_manager boolean not null,
 request_id uuid not null,
 body text not null check (length(body) between 1 and 3000),
 created_at timestamptz not null default clock_timestamp(),
 unique (account_id,sender_id,request_id)
);
create index on dz_private.manager_messages(account_id,id desc);
create table dz_private.manager_message_reads (
 account_id uuid not null references auth.users on delete cascade,
 reader_id uuid not null references auth.users on delete cascade,
 last_id bigint not null,
 primary key(account_id,reader_id)
);
alter table dz_private.manager_messages enable row level security;
alter table dz_private.manager_message_reads enable row level security;
revoke all on dz_private.manager_messages,dz_private.manager_message_reads from public,anon,authenticated;

create function public.manager_message_threads(p_self boolean) returns table(
 account_id uuid,name text,state text,unread bigint
) language sql stable security definer set search_path='' as $$
 select m.account_id,case when p_self then '' else coalesce(nullif(p.display_name,''),u.email,'') end,
  'open',count(*) filter(where m.sender_id is distinct from auth.uid() and m.id>coalesce(r.last_id,0))
 from dz_private.manager_messages m
 join auth.users u on u.id=m.account_id
 left join public.profiles p on p.id=m.account_id
 left join dz_private.manager_message_reads r on r.account_id=m.account_id and r.reader_id=auth.uid()
 where (p_self and m.account_id=auth.uid() and dz_private.confirmed())
    or (not p_self and dz_private.has_role('admin'))
 group by m.account_id,p.display_name,u.email order by max(m.id) desc limit 200
$$;

create function public.manager_message_history(p_account uuid,p_before bigint default null,p_self boolean default true)
returns table(id bigint,sender_role text,mine boolean,body text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select m.id,case when m.from_manager then 'admin' else 'account' end,m.sender_id=auth.uid(),m.body,m.created_at
 from dz_private.manager_messages m
 where m.account_id=p_account and (p_before is null or m.id<p_before)
  and ((p_self and p_account=auth.uid() and dz_private.confirmed()) or (not p_self and dz_private.has_role('admin')))
 order by m.id desc limit 50
$$;

create function public.manager_message_read(p_account uuid,p_last bigint,p_self boolean) returns void
language sql security definer set search_path='' as $$
 insert into dz_private.manager_message_reads(account_id,reader_id,last_id)
 select p_account,auth.uid(),m.id from dz_private.manager_messages m
 where m.id=p_last and m.account_id=p_account
  and ((p_self and p_account=auth.uid() and dz_private.confirmed()) or (not p_self and dz_private.has_role('admin')))
 on conflict(account_id,reader_id) do update set last_id=greatest(manager_message_reads.last_id,excluded.last_id)
$$;

create function public.manager_message_send(p_account uuid,p_request uuid,p_body text,p_self boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if p_self then
  if p_account is distinct from auth.uid() or not dz_private.confirmed() or not exists(
   select 1 from dz_private.manager_messages where account_id=p_account and from_manager
  ) then raise exception 'Unavailable' using errcode='42501'; end if;
 elsif p_self is distinct from false or not dz_private.has_role('admin')
    or p_account=auth.uid() or not exists(
     select 1 from auth.users where id=p_account and email_confirmed_at is not null
    ) then raise exception 'Unavailable' using errcode='42501'; end if;
 insert into dz_private.manager_messages(account_id,sender_id,from_manager,request_id,body)
 values(p_account,auth.uid(),not p_self,p_request,btrim(p_body))
 on conflict(account_id,sender_id,request_id) do nothing;
end $$;

revoke all on function public.manager_message_threads(boolean),
 public.manager_message_history(uuid,bigint,boolean),public.manager_message_read(uuid,bigint,boolean),
 public.manager_message_send(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.manager_message_threads(boolean),
 public.manager_message_history(uuid,bigint,boolean),public.manager_message_read(uuid,bigint,boolean),
 public.manager_message_send(uuid,uuid,text,boolean) to authenticated;
