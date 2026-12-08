begin;
create table dz_private.operator_rules (
 id uuid primary key default gen_random_uuid(),
 customer_bps integer not null check(customer_bps between 0 and 10000),
 carrier_bps integer not null check(carrier_bps between 0 and 10000),
 customer_days integer not null check(customer_days between 1 and 3650),
 carrier_days integer not null check(carrier_days between 1 and 3650),
 cap_bps integer not null check(cap_bps between 0 and 10000),
 created_at timestamptz not null default clock_timestamp()
);
create table dz_private.operator_commission_snapshots (
 payment_id uuid primary key references public.transport_payments on delete restrict,
 rule_id uuid not null references dz_private.operator_rules,
 recognized_at timestamptz not null default clock_timestamp()
);
create table dz_private.operator_commissions (
 id uuid primary key default gen_random_uuid(),
 payment_id uuid not null references dz_private.operator_commission_snapshots on delete restrict,
 kind text not null check(kind in ('customer','carrier')),
 operator_id uuid not null references auth.users on delete restrict,
 source_account_id uuid references auth.users on delete set null,
 applied_bps integer not null check(applied_bps between 1 and 10000),
 base_minor integer not null check(base_minor>=0),
 amount_minor integer not null check(amount_minor>=0),
 currency text not null,
 state text not null check(state in ('pending','confirmed','void')),
 confirmed_at timestamptz,
 created_at timestamptz not null default clock_timestamp(),
 unique(payment_id,kind)
);
create index on dz_private.operator_commissions(operator_id,created_at desc);
create table dz_private.operator_payouts (
 commission_id uuid primary key references dz_private.operator_commissions on delete restrict,
 amount_minor integer not null check(amount_minor>0),
 reference text not null check(length(reference) between 3 and 200),
 recorded_by uuid references auth.users on delete set null,
 recorded_at timestamptz not null default clock_timestamp()
);
alter table dz_private.operator_rules enable row level security;
alter table dz_private.operator_commission_snapshots enable row level security;
alter table dz_private.operator_commissions enable row level security;
alter table dz_private.operator_payouts enable row level security;
revoke all on dz_private.operator_rules,dz_private.operator_commission_snapshots,dz_private.operator_commissions,
 dz_private.operator_payouts from public,anon,authenticated;

create function public.operator_set_rule(p_customer_bps integer,p_carrier_bps integer,p_customer_days integer,
 p_carrier_days integer,p_cap_bps integer,p_reason text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable'; end if;
 insert into dz_private.operator_rules(customer_bps,carrier_bps,customer_days,carrier_days,cap_bps)
 values(p_customer_bps,p_carrier_bps,p_customer_days,p_carrier_days,p_cap_bps) returning id into result;
 insert into dz_private.operator_audit(actor_id,record_id,action,reason)
 values(auth.uid(),result,'commission_rule',btrim(p_reason));
 return result;
end $$;

create function dz_private.operator_calculate(p_payment uuid) returns void
language plpgsql security definer set search_path='' as $$
declare payment public.transport_payments; rules dz_private.operator_rules; inquiry_state public.transport_status;
declare charge_exists boolean; buyer uuid; carrier uuid; buyer_bps integer:=0; carrier_bps integer:=0;
declare requested integer; basis integer; outcome text; eligible boolean; settled boolean;
begin
 select * into payment from public.transport_payments where id=p_payment;
 if not found or payment.state in ('checkout_pending','payment_failed','expired') then return; end if;
 select status into inquiry_state from public.transport_inquiries where id=payment.inquiry_id;
 select exists(select 1 from dz_private.payment_stripe where payment_id=p_payment and charge_id is not null) into charge_exists;
 if not charge_exists then return; end if;
 eligible:=not payment.superseded and inquiry_state<>'cancelled' and payment.state<>'refunded';
 settled:=inquiry_state='completed' and payment.settled_at is not null
  and payment.state in ('paid','partially_refunded') and not payment.card_dispute and not payment.delivery_dispute;
 basis:=greatest(0,coalesce(payment.commission_minor,0)-coalesce(payment.vat_minor,0));
 -- Quick Deal can be paid before a carrier is selected. Wait until both participants are known.
 if eligible and payment.partner_id is not null and payment.commission_minor is not null
   and not exists(select 1 from dz_private.operator_commission_snapshots where payment_id=p_payment) then
  select * into rules from dz_private.operator_rules where created_at<=payment.created_at
  order by created_at desc,id desc limit 1;
  if not found then return; end if;
  insert into dz_private.operator_commission_snapshots(payment_id,rule_id) values(p_payment,rules.id) on conflict do nothing;
  if found then
   select a.operator_id into buyer from dz_private.operator_attribution a join public.user_roles r
    on r.user_id=a.operator_id and r.role='operator' and r.approved
    where a.account_id=payment.customer_id and a.kind='customer'
     and a.attributed_at<=payment.created_at and payment.created_at<a.attributed_at+make_interval(days=>rules.customer_days);
   select a.operator_id into carrier from dz_private.operator_attribution a join public.user_roles r
    on r.user_id=a.operator_id and r.role='operator' and r.approved
    where a.account_id=payment.partner_id and a.kind='carrier'
     and a.attributed_at<=case when payment.kind='quote' then payment.created_at else clock_timestamp() end
     and (case when payment.kind='quote' then payment.created_at else clock_timestamp() end)
      <a.attributed_at+make_interval(days=>rules.carrier_days);
   buyer_bps:=case when buyer is null then 0 else rules.customer_bps end;
   carrier_bps:=case when carrier is null then 0 else rules.carrier_bps end;
   requested:=buyer_bps+carrier_bps;
   if buyer_bps>0 and carrier_bps>0 and requested>rules.cap_bps then
    buyer_bps:=buyer_bps*rules.cap_bps/requested;
    carrier_bps:=carrier_bps*rules.cap_bps/requested;
   end if;
   if buyer_bps>0 then
    insert into dz_private.operator_commissions(payment_id,kind,operator_id,source_account_id,applied_bps,base_minor,amount_minor,currency,state)
    values(p_payment,'customer',buyer,payment.customer_id,buyer_bps,0,0,payment.currency,'pending');
   end if;
   if carrier_bps>0 then
    insert into dz_private.operator_commissions(payment_id,kind,operator_id,source_account_id,applied_bps,base_minor,amount_minor,currency,state)
    values(p_payment,'carrier',carrier,payment.partner_id,carrier_bps,0,0,payment.currency,'pending');
   end if;
  end if;
 end if;
 outcome:=case when not eligible then 'void' when settled then 'confirmed' else 'pending' end;
 update dz_private.operator_commissions set
  base_minor=case when eligible and source_account_id is not distinct from case kind when 'customer' then payment.customer_id else payment.partner_id end then basis else 0 end,
  amount_minor=case when eligible and source_account_id is not distinct from case kind when 'customer' then payment.customer_id else payment.partner_id end then (basis::bigint*applied_bps/10000)::integer else 0 end,
  state=case when source_account_id is distinct from case kind when 'customer' then payment.customer_id else payment.partner_id end then 'void' else outcome end,
  confirmed_at=case when outcome='confirmed' then coalesce(confirmed_at,clock_timestamp()) else confirmed_at end
 where payment_id=p_payment;
end $$;

create function dz_private.operator_payment_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform dz_private.operator_calculate(new.id);
 return null;
end $$;
create trigger operator_payment_changed after insert or update of partner_id,state,commission_minor,vat_minor,settled_at,
 superseded,card_dispute,delivery_dispute on public.transport_payments for each row
 execute function dz_private.operator_payment_changed();

create function dz_private.operator_status_changed() returns trigger
language plpgsql security definer set search_path='' as $$
declare payment uuid;
begin
 for payment in select id from public.transport_payments where inquiry_id=new.id
 loop
  perform dz_private.operator_calculate(payment);
 end loop;
 return null;
end $$;
create trigger operator_status_changed after update of status on public.transport_inquiries
 for each row when (new.status is distinct from old.status and new.status in ('completed','cancelled'))
 execute function dz_private.operator_status_changed();

create function public.operator_record_payout(p_commission uuid,p_amount_minor integer,p_reference text) returns void
language plpgsql security definer set search_path='' as $$
declare item dz_private.operator_commissions; paid dz_private.operator_payouts;
begin
 if not dz_private.has_role('admin') then raise exception 'Unavailable'; end if;
 select * into item from dz_private.operator_commissions where id=p_commission for update;
 if not found then raise exception 'Unavailable'; end if;
 select * into paid from dz_private.operator_payouts where commission_id=p_commission;
 if found and paid.amount_minor=p_amount_minor and paid.reference=btrim(p_reference) then return; end if;
 if found or item.state<>'confirmed' or item.amount_minor<1 or item.amount_minor is distinct from p_amount_minor
 then raise exception 'Unavailable'; end if;
 insert into dz_private.operator_payouts values(p_commission,p_amount_minor,btrim(p_reference),auth.uid(),clock_timestamp());
 insert into dz_private.operator_audit(actor_id,record_id,action,reason)
 values(auth.uid(),p_commission,'payout_recorded',btrim(p_reference));
end $$;

create function public.operator_commissions(p_month date,p_offset integer default 0)
returns table(id uuid,reference uuid,operator_id uuid,kind text,rule_id uuid,applied_bps integer,
 base_minor integer,amount_minor integer,currency text,state text,paid_minor integer,adjustment_minor integer,
 payout_reference text,recorded_at timestamptz,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select c.id,i.reference,c.operator_id,c.kind,s.rule_id,c.applied_bps,c.base_minor,c.amount_minor,c.currency,c.state,
  coalesce(p.amount_minor,0),greatest(0,coalesce(p.amount_minor,0)-c.amount_minor),
  p.reference,p.recorded_at,c.created_at
 from dz_private.operator_commissions c
 join dz_private.operator_commission_snapshots s on s.payment_id=c.payment_id
 join public.transport_payments t on t.id=c.payment_id
 join public.transport_inquiries i on i.id=t.inquiry_id
 left join dz_private.operator_payouts p on p.commission_id=c.id
 where extract(day from p_month)=1
  and c.created_at>=p_month::timestamp at time zone 'UTC'
  and c.created_at<(p_month+interval '1 month') at time zone 'UTC'
  and (dz_private.has_role('admin') or (c.operator_id=auth.uid() and dz_private.has_role('operator')))
 order by c.created_at desc,c.id offset greatest(0,p_offset) limit 100
$$;
create function public.operator_current_rule() returns setof jsonb
language sql stable security definer set search_path='' as $$
 select to_jsonb(r) from dz_private.operator_rules r
 where dz_private.has_role('admin') or dz_private.has_role('operator') order by created_at desc,id desc limit 1
$$;
revoke execute on function dz_private.operator_calculate(uuid),dz_private.operator_payment_changed(),
 dz_private.operator_status_changed() from public,anon,authenticated;
revoke execute on function public.operator_set_rule(integer,integer,integer,integer,integer,text),
 public.operator_record_payout(uuid,integer,text),public.operator_commissions(date,integer),public.operator_current_rule()
 from public,anon,authenticated;
grant execute on function public.operator_set_rule(integer,integer,integer,integer,integer,text),
 public.operator_record_payout(uuid,integer,text),public.operator_commissions(date,integer),public.operator_current_rule() to authenticated;
commit;
