begin;
create function pg_temp.op_assert(value boolean, description text) returns void language plpgsql as $$
begin
 if value is distinct from true then raise exception 'Operator assertion: %',description; end if;
end $$;

insert into auth.users(id,email,email_confirmed_at) values
 ('91000000-0000-0000-0000-000000000001','manager@example.invalid',now()),
 ('91000000-0000-0000-0000-000000000002','operator-a@example.invalid',now()),
 ('91000000-0000-0000-0000-000000000003','operator-b@example.invalid',now()),
 ('91000000-0000-0000-0000-000000000004','existing@example.invalid',now());
insert into public.user_roles(user_id,role,approved) values('91000000-0000-0000-0000-000000000001','admin',true);
update dz_private.payment_settings set enabled=true;
update dz_private.quick_deal_settings set enabled=true;

set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal1"}';
do $$
begin
 begin
  perform public.operator_set_role('91000000-0000-0000-0000-000000000002',true,'Fixture authorization');
  raise exception 'AAL1 assigned an operator' using errcode='XX000';
 exception when raise_exception then null; end;
end $$;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal2"}';
select public.operator_set_role('91000000-0000-0000-0000-000000000002',true,'Fixture authorization');
select public.operator_set_role('91000000-0000-0000-0000-000000000003',true,'Fixture authorization');
select public.operator_set_owner('91000000-0000-0000-0000-000000000004','91000000-0000-0000-0000-000000000002','Existing customer requests help');
select public.operator_set_rule(2000,3000,365,365,4000,'Synthetic rules only');

set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000002"}';
select set_config('op.contact',public.operator_save_contact(null,'customer','Buyer','BUYER@example.invalid','Internal',current_date)::text,true);
select pg_temp.op_assert(public.operator_save_contact(null,'customer','Buyer','buyer@example.invalid','Internal',current_date)::text=
 current_setting('op.contact'),'Duplicate contact normalizes email');
select set_config('op.invite',public.operator_issue_invitation(current_setting('op.contact')::uuid,'sl')->>'token',true);
select pg_temp.op_assert(public.operator_issue_invitation(current_setting('op.contact')::uuid,'de')->>'token'=current_setting('op.invite'),
 'Duplicate invitation reuses its delivery key');

set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000003"}';
select pg_temp.op_assert(jsonb_array_length(public.operator_workspace()->'contacts')=0,'Other operator cannot list contacts');
do $$
begin
 begin
  perform public.operator_issue_invitation(current_setting('op.contact')::uuid,'en');
  raise exception 'Foreign contact opened' using errcode='XX000';
 exception when raise_exception then null; end;
 begin
  perform * from dz_private.operator_contacts;
  raise exception 'Private records directly exposed' using errcode='XX000';
 exception when insufficient_privilege then null; end;
end $$;
select set_config('op.ref',public.operator_workspace()->>'code',true);
select set_config('op.carrier_contact',public.operator_save_contact(null,'carrier','Carrier','carrier@example.invalid','',current_date)::text,true);
select set_config('op.carrier_invite',public.operator_issue_invitation(current_setting('op.carrier_contact')::uuid,'de')->>'token',true);

reset role;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data) values
 ('91000000-0000-0000-0000-000000000005','buyer@example.invalid',null,jsonb_build_object(
   'dz_signup_intent','customer','dz_operator_invite',current_setting('op.invite'),'dz_operator_ref',current_setting('op.ref'))),
 ('91000000-0000-0000-0000-000000000006','carrier@example.invalid',null,jsonb_build_object(
   'dz_signup_intent','carrier','dz_operator_invite',current_setting('op.carrier_invite'))),
 ('91000000-0000-0000-0000-000000000007','wrong@example.invalid',now(),jsonb_build_object('dz_operator_invite',current_setting('op.invite'))),
 ('91000000-0000-0000-0000-000000000008','general@example.invalid',now(),jsonb_build_object('dz_signup_intent','customer','dz_operator_ref',current_setting('op.ref')));
select pg_temp.op_assert((select count(*)=1 from dz_private.operator_attribution),'Unconfirmed or wrong-email signups do not activate');
update auth.users set email_confirmed_at=now() where id in ('91000000-0000-0000-0000-000000000005','91000000-0000-0000-0000-000000000006');
update auth.users set raw_user_meta_data=jsonb_build_object('dz_operator_ref',current_setting('op.ref')),
 email_confirmed_at=now() where id in ('91000000-0000-0000-0000-000000000004','91000000-0000-0000-0000-000000000005');
select pg_temp.op_assert((select count(*)=3 from dz_private.operator_attribution),'Each verified signup counted once');
select pg_temp.op_assert((select operator_id='91000000-0000-0000-0000-000000000002' and source='invitation'
 from dz_private.operator_attribution where account_id='91000000-0000-0000-0000-000000000005'),'Personal invitation takes priority');
insert into public.user_roles(user_id,role,approved) values('91000000-0000-0000-0000-000000000006','partner',true);
insert into public.partner_applications(applicant_id,state) values('91000000-0000-0000-0000-000000000006','approved');
set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000003"}';
select pg_temp.op_assert(exists(select from jsonb_array_elements(public.operator_workspace()->'accounts') a
 where a->>'account_id'='91000000-0000-0000-0000-000000000006' and a->>'carrier_state'='approved'),
 'Operator sees assigned carrier approval');
select public.operator_support_send('91000000-0000-0000-0000-000000000006','91100000-0000-0000-0000-000000000003','Carrier onboarding support');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000006"}';
select pg_temp.op_assert((select count(*)=1 from public.operator_support_messages('91000000-0000-0000-0000-000000000006')),
 'Carrier sees their own support conversation');


set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000002"}';
select public.operator_support_send('91000000-0000-0000-0000-000000000005','91100000-0000-0000-0000-000000000001','Welcome');
select public.operator_support_send('91000000-0000-0000-0000-000000000005','91100000-0000-0000-0000-000000000001','Welcome');
select public.operator_support_update('91000000-0000-0000-0000-000000000005','escalated','Call tomorrow','Private note');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000005","email":"buyer@example.invalid"}';
select pg_temp.op_assert((select unread=1 and note is null from public.operator_support_threads(true)), 'Account sees unread but no internal note');
select public.operator_support_read('91000000-0000-0000-0000-000000000005',id)
 from public.operator_support_messages('91000000-0000-0000-0000-000000000005');
select pg_temp.op_assert((select unread=0 from public.operator_support_threads(true)), 'Read cursor is recorded');
select public.operator_support_send('91000000-0000-0000-0000-000000000005','91100000-0000-0000-0000-000000000002','Thanks');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000003"}';
select pg_temp.op_assert(not exists(select from public.operator_support_messages('91000000-0000-0000-0000-000000000005')),
 'Other operator cannot read support');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal2"}';
select pg_temp.op_assert((select count(*)=2 from public.operator_support_messages('91000000-0000-0000-0000-000000000005')),
 'MFA administrator can read escalated support');
select public.operator_set_owner('91000000-0000-0000-0000-000000000005','91000000-0000-0000-0000-000000000003','Transferred with permission');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000002"}';
select pg_temp.op_assert(not exists(select from public.operator_support_messages('91000000-0000-0000-0000-000000000005')),
 'Original operator lost support access after transfer');

set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000005","email":"buyer@example.invalid"}';
select public.v8_begin_checkout('quick_deal',null,'91200000-0000-0000-0000-000000000001',
 jsonb_build_object('amount',50000,'origin','SI','destination','DE','description','Affiliate fixture',
  'category','pallet','pickup',daterange(current_date+1,current_date+2),'delivery',daterange(current_date+2,current_date+3),
  'vehicle','van','weight',100,'dimensions','one pallet','vat','test','requirements','insurance'));
reset role;
update public.transport_payments set created_at=clock_timestamp() where id='91200000-0000-0000-0000-000000000001';
select set_config('op.deal',deal_id::text,true),set_config('op.inquiry',inquiry_id::text,true)
 from public.transport_payments where id='91200000-0000-0000-0000-000000000001';
set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal2"}';
select public.attest_quick_deal_eligibility(current_setting('op.deal')::uuid,'91000000-0000-0000-0000-000000000006',now()+interval '2 days');

set local role service_role;
select public.v8_payment_event('evt_operator_paid','91200000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_operator","amount":50000,"currency":"eur","intent":"pi_operator","charge":"ch_operator"}');
select public.v8_payment_event('evt_operator_paid','91200000-0000-0000-0000-000000000001','paid',
 '{"session":"cs_operator","amount":50000,"currency":"eur","intent":"pi_operator","charge":"ch_operator"}');

set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000006"}';
select public.v8_accept_quick_deal(current_setting('op.deal')::uuid,50000,'free');
select public.advance_transport(current_setting('op.inquiry')::uuid,'picked_up');
select public.advance_transport(current_setting('op.inquiry')::uuid,'in_transit');
select public.advance_transport(current_setting('op.inquiry')::uuid,'delivered');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000005","email":"buyer@example.invalid"}';
select public.v8_payment_action('91200000-0000-0000-0000-000000000001','confirm');

reset role;
insert into dz_private.carrier_connect(partner_id,account_id) values('91000000-0000-0000-0000-000000000006','acct_operator_fixture');
update dz_private.payment_operations set status='done' where kind='checkout';
set local role service_role;
select public.v8_claim_operation('transfer:91200000-0000-0000-0000-000000000001');
select public.v8_transfer_event('evt_operator_transfer','91200000-0000-0000-0000-000000000001',
 '{"id":"tr_operator","amount":45000,"destination":"acct_operator_fixture","source_transaction":"ch_operator","currency":"eur"}');

set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000002"}';
select pg_temp.op_assert((select count(*)=1 and min(amount_minor)=800 and min(state)='confirmed'
 from public.operator_commissions(date_trunc('month',current_date)::date)),'Acquirer sees their capped share after verified settlement');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000003"}';
select pg_temp.op_assert((select count(*)=1 and min(amount_minor)=1200
 from public.operator_commissions(date_trunc('month',current_date)::date)),'New support owner cannot see or gain other operator commission');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal2"}';
select public.operator_record_payout(id,800,'Fixture payment reference') from public.operator_commissions(date_trunc('month',current_date)::date)
 where kind='customer';
select public.operator_record_payout(id,800,'Fixture payment reference') from public.operator_commissions(date_trunc('month',current_date)::date)
 where kind='customer';
select public.v8_payment_action('91200000-0000-0000-0000-000000000001','refund','Fixture partial refund',10000);
set local role service_role;
select public.v8_payment_event('evt_operator_refund','91200000-0000-0000-0000-000000000001','refund','{"charge":"ch_operator","refunded":10000}');
select public.v8_payment_event('evt_operator_refund','91200000-0000-0000-0000-000000000001','refund','{"charge":"ch_operator","refunded":10000}');
reset role;
select pg_temp.op_assert((select count(*)=2 from dz_private.operator_commissions),'Repeated payment events preserve one line per side');
select pg_temp.op_assert((select count(*)=1 and min(amount_minor)=800 from dz_private.operator_payouts),'Recorded payouts remain immutable');

set local role authenticated;
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000001","aal":"aal2"}';
select pg_temp.op_assert((select adjustment_minor=160 and paid_minor=800
 from public.operator_commissions(date_trunc('month',current_date)::date) where kind='customer'),'Partial refund after payout creates the correct adjustment');
select public.operator_correct_attribution('91000000-0000-0000-0000-000000000005','91000000-0000-0000-0000-000000000003','Fixture correction');
select pg_temp.op_assert(
 exists(select from public.operator_audit_log() where action='attribution' and reason='Fixture correction')
 and (select operator_id='91000000-0000-0000-0000-000000000002' from public.operator_commissions(date_trunc('month',current_date)::date) where kind='customer'),
 'Correction is audited without editing the original commission snapshot');
select public.operator_set_role('91000000-0000-0000-0000-000000000003',false,'Fixture role withdrawal');
select pg_temp.op_assert(exists(select from public.operator_support_threads()
 where account_id='91000000-0000-0000-0000-000000000006' and state='escalated'),
 'Unassigned conversations are escalated when their operator role is withdrawn');
set local request.jwt.claims='{"sub":"91000000-0000-0000-0000-000000000003"}';
select pg_temp.op_assert(not exists(select from public.operator_support_threads()), 'Role withdrawal ends support access');
select pg_temp.op_assert(not exists(select from public.operator_commissions(date_trunc('month',current_date)::date)),
 'Role withdrawal ends commission access');
rollback;
