begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('36000000-0000-0000-0000-000000000001','manager@example.invalid',now()),
 ('36000000-0000-0000-0000-000000000002','recipient@example.invalid',now()),
 ('36000000-0000-0000-0000-000000000003','operator@example.invalid',now()),
 ('36000000-0000-0000-0000-000000000004','unconfirmed@example.invalid',null);
insert into public.user_roles(user_id,role,approved) values
 ('36000000-0000-0000-0000-000000000001','admin',true),
 ('36000000-0000-0000-0000-000000000003','operator',true);
set local role authenticated;
set local request.jwt.claims='{"sub":"36000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$ begin
 perform public.manager_message_send('36000000-0000-0000-0000-000000000002','36000000-0000-0000-0000-000000000011','Without MFA',false);
 raise exception 'Unverified manager was able to send' using errcode='XX000';
exception when insufficient_privilege then null;
end $$;

set local request.jwt.claims='{"sub":"36000000-0000-0000-0000-000000000001","aal":"aal2"}';
select public.manager_message_send('36000000-0000-0000-0000-000000000002','36000000-0000-0000-0000-000000000011','Private fixture',false);
select public.manager_message_send('36000000-0000-0000-0000-000000000002','36000000-0000-0000-0000-000000000011','Duplicate fixture',false);
do $$ begin
 perform public.manager_message_send('36000000-0000-0000-0000-000000000004','36000000-0000-0000-0000-000000000013','Unconfirmed account',false);
 raise exception 'Message to unconfirmed account allowed' using errcode='XX000';
exception when insufficient_privilege then null;
end $$;

set local request.jwt.claims='{"sub":"36000000-0000-0000-0000-000000000003","aal":"aal2"}';
do $$ begin
 if exists(select from public.manager_message_threads(false))
 or exists(select from public.manager_message_history('36000000-0000-0000-0000-000000000002',null,false)) then
  raise exception 'Operator can see private messages';
 end if;
 begin
  perform public.manager_message_send('36000000-0000-0000-0000-000000000002','36000000-0000-0000-0000-000000000012','Forged',true);
  raise exception 'Operator sent as another account' using errcode='XX000';
 exception when insufficient_privilege then null;
 end;
end $$;

set local request.jwt.claims='{"sub":"36000000-0000-0000-0000-000000000002","aal":"aal1"}';
do $$
declare message bigint;
begin
 select id into strict message from public.manager_message_history(auth.uid(),null,true) where body='Private fixture';
 if (select count(*) from public.manager_message_history(auth.uid(),null,true))<>1
 or (select unread from public.manager_message_threads(true))<>1 then raise exception 'Missing or duplicate message'; end if;
 perform public.manager_message_read(auth.uid(),message,true);
 if (select unread from public.manager_message_threads(true))<>0 then raise exception 'Read cursor not updated'; end if;
end $$;
select public.manager_message_send('36000000-0000-0000-0000-000000000002','36000000-0000-0000-0000-000000000012','Reply fixture',true);

set local request.jwt.claims='{"sub":"36000000-0000-0000-0000-000000000001","aal":"aal2"}';
do $$ begin
 if not exists(select from public.manager_message_history('36000000-0000-0000-0000-000000000002',null,false) where body='Reply fixture')
 or (select unread from public.manager_message_threads(false))<>1 then raise exception 'Manager did not receive reply'; end if;
end $$;
rollback;
