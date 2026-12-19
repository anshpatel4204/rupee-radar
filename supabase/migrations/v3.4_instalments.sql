-- =============================================================
-- Rupee Radar v3.4: instalment plans (an EMI of ₹5,000 for 6 months)
-- Run once on an existing project, after the v3.2 migration
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once. Run it before v3.4 is merged
-- to main: the app reads the new columns from v3.4 on.
--
-- A recurring payment can end when a total is paid, not after a number of
-- times. What counts is the money: pay ₹10,000 one month on a ₹5,000 EMI
-- and the plan needs one instalment fewer; pay less and it needs more.
-- The last instalment asks for only what's left, and once nothing is left
-- the plan stops.
--
-- What it does
-- 1. recurring_rules gets total_paise (the plan's total),
--    already_paid_paise (paid before the app tracked it) and paid_paise
--    (what the plan's own entries add up to, kept by the database).
-- 2. recurring_plan_paid(): what a rule's entries add up to.
-- 3. The rule's save trigger keeps paid_paise right, and a trigger on
--    transactions does it again whenever an entry of a plan is added,
--    changed, moved or deleted. A paid-off plan opens again if its
--    entries no longer add up to the total.
-- 4. post_due_recurring(): a plan's automatic entries take only what's
--    left, and stop when it's paid off.
-- 5. handle_due(): refuses a paid-off plan, and more than what's left.
-- 6. pay_extra(): a payment towards a plan on any day, on top of its
--    instalments.
-- =============================================================

begin;

-- -------------------------------------------------------------
-- 1. The plan on the rule
-- -------------------------------------------------------------
alter table public.recurring_rules
  add column if not exists total_paise bigint,
  add column if not exists already_paid_paise bigint not null default 0,
  add column if not exists paid_paise bigint not null default 0;

alter table public.recurring_rules drop constraint if exists recurring_rules_plan_total;
alter table public.recurring_rules add constraint recurring_rules_plan_total
  check (total_paise is null or (total_paise > 0 and total_paise <= 100000000000));

-- A plan ends when it's paid, not on a date or after a number of times.
alter table public.recurring_rules drop constraint if exists recurring_rules_plan_ends;
alter table public.recurring_rules add constraint recurring_rules_plan_ends
  check (total_paise is null or (end_date is null and max_count is null));

-- What was paid before the app is less than the total (none without a plan).
alter table public.recurring_rules drop constraint if exists recurring_rules_plan_already;
alter table public.recurring_rules add constraint recurring_rules_plan_already
  check (already_paid_paise >= 0
         and (case when total_paise is null then already_paid_paise = 0
                   else already_paid_paise < total_paise end));

-- -------------------------------------------------------------
-- 2. What a plan's entries add up to
-- -------------------------------------------------------------
-- Only the rule owner's own entries count, whoever runs it (the hourly
-- job runs as the database owner and sees everyone's).
create or replace function public.recurring_plan_paid(p_rule uuid, p_user uuid)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(t.amount_paise), 0)::bigint
    from public.transactions t
   where t.recurring_id = p_rule
     and t.user_id = p_user;
$$;

revoke all on function public.recurring_plan_paid(uuid, uuid) from public, anon;
grant execute on function public.recurring_plan_paid(uuid, uuid) to authenticated;

-- -------------------------------------------------------------
-- 3. Keeping paid_paise right
-- -------------------------------------------------------------
-- As in v2.2 (next_due), and now paid_paise: worked out on every save, so
-- it can't be set by hand.
create or replace function public.recurring_rules_before_save()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.handled_through := null;
    new.times_done := 0;
  elsif old.paused and not new.paused then
    new.handled_through := greatest(
      coalesce(new.handled_through, new.start_date - 1),
      public.user_today(new.user_id) - 1);
  end if;

  if new.total_paise is null then
    new.already_paid_paise := 0;
    new.paid_paise := 0;
  else
    new.paid_paise := public.recurring_plan_paid(new.id, new.user_id);
  end if;

  new.next_due := public.recurring_next(
    new.start_date, new.unit, new.every, new.last_day,
    greatest(coalesce(new.handled_through, new.start_date - 1), new.start_date - 1));
  new.updated_at := now();
  return new;
end;
$$;

-- An entry of a plan added, changed, moved to another rule or deleted:
-- the plan (or both plans) work out what's paid again.
create or replace function public.transactions_after_change_plan()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.recurring_id is not null then
    update public.recurring_rules
       set paid_paise = public.recurring_plan_paid(id, user_id)
     where id = old.recurring_id
       and total_paise is not null;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.recurring_id is not null
     and (tg_op = 'INSERT' or new.recurring_id is distinct from old.recurring_id) then
    update public.recurring_rules
       set paid_paise = public.recurring_plan_paid(id, user_id)
     where id = new.recurring_id
       and total_paise is not null;
  end if;
  return null;
end;
$$;

drop trigger if exists transactions_after_change_plan on public.transactions;
create trigger transactions_after_change_plan
  after insert or update of amount_paise, recurring_id, user_id or delete on public.transactions
  for each row execute function public.transactions_after_change_plan();

-- -------------------------------------------------------------
-- 4. Automatic rules: a plan takes only what's left, then stops
-- -------------------------------------------------------------
create or replace function public.post_due_recurring()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r        public.recurring_rules;
  v_today  date;
  v_due    date;
  v_done   integer;
  v_left   bigint;
  v_amount bigint;
  v_n      integer;
  v_total  integer := 0;
begin
  for r in
    select *
      from public.recurring_rules
     where auto_add and not paused
     order by user_id, next_due
       for update skip locked
  loop
    v_today := public.user_today(r.user_id);
    v_due := r.next_due;
    v_done := r.times_done;
    v_left := case when r.total_paise is null then null
                   else r.total_paise - r.already_paid_paise - public.recurring_plan_paid(r.id, r.user_id) end;
    v_n := 0;
    while v_due <= v_today
      and (r.end_date is null or v_due <= r.end_date)
      and (r.max_count is null or v_done < r.max_count)
      and (v_left is null or v_left > 0)
      and v_n < 400
    loop
      v_amount := case when v_left is null then r.amount_paise else least(r.amount_paise, v_left) end;
      insert into public.transactions
        (user_id, type, amount_paise, category_id, account_id, to_account_id,
         payment_mode, date, note, recurring_id, recurring_date)
      values
        (r.user_id, r.type, v_amount, r.category_id, r.account_id, r.to_account_id,
         r.payment_mode, v_due, r.note, r.id, v_due)
      on conflict (recurring_id, recurring_date) where recurring_id is not null do nothing;

      v_done := v_done + 1;
      v_n := v_n + 1;
      update public.recurring_rules
         set handled_through = v_due, times_done = v_done
       where id = r.id
      returning next_due,
                case when total_paise is null then null
                     else total_paise - already_paid_paise - paid_paise end
           into v_due, v_left;
    end loop;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end;
$$;

revoke all on function public.post_due_recurring() from public, anon;
grant execute on function public.post_due_recurring() to authenticated;

-- -------------------------------------------------------------
-- 5. Ask-first rules: not after a plan is paid off, and not more than
--    what's left
-- -------------------------------------------------------------
-- Without p_amount, a plan's instalment is its amount or what's left,
-- whichever is less. More than what's left gets 22023.
create or replace function public.handle_due(
  p_rule   uuid,
  p_date   date,
  p_action text,
  p_amount bigint default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r        public.recurring_rules;
  v_id     uuid;
  v_left   bigint;
  v_amount bigint;
begin
  if p_action not in ('add', 'skip') then
    raise exception 'Action must be add or skip' using errcode = '22023';
  end if;

  select * into r from public.recurring_rules where id = p_rule for update;
  if not found then
    raise exception 'Recurring payment not found' using errcode = 'P0002';
  end if;
  v_left := case when r.total_paise is null then null
                 else r.total_paise - r.already_paid_paise - public.recurring_plan_paid(r.id, r.user_id) end;
  if r.next_due is distinct from p_date
     or (r.end_date is not null and r.next_due > r.end_date)
     or (r.max_count is not null and r.times_done >= r.max_count)
     or (v_left is not null and v_left <= 0) then
    raise exception 'This date was already handled' using errcode = '55000';
  end if;

  if p_action = 'add' then
    v_amount := coalesce(p_amount, case when v_left is null then r.amount_paise else least(r.amount_paise, v_left) end);
    if v_left is not null and v_amount > v_left then
      raise exception 'Only % paise are left to pay on this plan', v_left
        using errcode = '22023', hint = 'plan_left';
    end if;
    insert into public.transactions
      (user_id, type, amount_paise, category_id, account_id, to_account_id,
       payment_mode, date, note, recurring_id, recurring_date)
    values
      (r.user_id, r.type, v_amount, r.category_id, r.account_id, r.to_account_id,
       r.payment_mode, p_date, r.note, r.id, p_date)
    returning id into v_id;
  end if;

  update public.recurring_rules
     set handled_through = p_date, times_done = times_done + 1
   where id = p_rule;

  return v_id;
end;
$$;

revoke all on function public.handle_due(uuid, date, text, bigint) from public, anon;
grant execute on function public.handle_due(uuid, date, text, bigint) to authenticated;

-- -------------------------------------------------------------
-- 6. Paying extra towards a plan
-- -------------------------------------------------------------
-- Adds an entry of p_amount on p_date (today if not given) towards the
-- plan, outside its schedule: the dates stay, and fewer are needed. Not
-- more than what's left (22023), not on a paid-off plan (55000).
create or replace function public.pay_extra(
  p_rule   uuid,
  p_amount bigint,
  p_date   date default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r      public.recurring_rules;
  v_id   uuid;
  v_left bigint;
begin
  select * into r from public.recurring_rules where id = p_rule for update;
  if not found then
    raise exception 'Recurring payment not found' using errcode = 'P0002';
  end if;
  if r.total_paise is null then
    raise exception 'Only an instalment plan takes extra payments' using errcode = '22023';
  end if;
  v_left := r.total_paise - r.already_paid_paise - public.recurring_plan_paid(r.id, r.user_id);
  if v_left <= 0 then
    raise exception 'This plan is already paid off' using errcode = '55000';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount greater than 0' using errcode = '22023';
  end if;
  if p_amount > v_left then
    raise exception 'Only % paise are left to pay on this plan', v_left
      using errcode = '22023', hint = 'plan_left';
  end if;

  insert into public.transactions
    (user_id, type, amount_paise, category_id, account_id, to_account_id,
     payment_mode, date, note, recurring_id, recurring_date)
  values
    (r.user_id, r.type, p_amount, r.category_id, r.account_id, r.to_account_id,
     r.payment_mode, coalesce(p_date, public.user_today(r.user_id)), r.note, r.id, null)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.pay_extra(uuid, bigint, date) from public, anon;
grant execute on function public.pay_extra(uuid, bigint, date) to authenticated;

commit;
