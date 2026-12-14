-- =============================================================
-- Rupee Radar v2.2: recurring payments and income
-- Run once on an existing project, after the v2.1 migrations
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once.
--
-- What it does
-- 1. recurring_rules: rent, salary, subscriptions, SIPs... an amount,
--    category, account (or two, for a transfer), how often, when it
--    starts and ends, and whether a due one is added automatically or
--    asked about first.
-- 2. transactions remember the rule and the date they were made for, so
--    one date is never added twice.
-- 3. recurring_next(): the next date of a rule after a given day.
-- 4. post_due_recurring(): adds the entries of automatic rules that are
--    due. The app calls it when it opens; a server job (pg_cron) calls it
--    every hour for everyone, so entries appear even when the app isn't
--    opened.
-- 5. handle_due(): add or skip one due entry of an ask-first rule.
-- 6. Deleting a category or an account keeps its recurring rules working.
-- =============================================================

begin;

-- -------------------------------------------------------------
-- 1. Recurring rules
-- -------------------------------------------------------------
create table if not exists public.recurring_rules (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name             text not null check (char_length(btrim(name)) between 1 and 60),
  type             text not null check (type in ('income', 'expense', 'transfer')),
  amount_paise     bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  -- The amount changes each time (an electricity bill): always asked first.
  amount_varies    boolean not null default false,
  category_id      uuid references public.categories(id) on delete restrict,
  account_id       uuid not null references public.accounts(id) on delete restrict,
  to_account_id    uuid references public.accounts(id) on delete restrict,
  payment_mode     text check (payment_mode is null or payment_mode in ('upi', 'cash', 'card', 'bank')),
  note             text check (note is null or char_length(note) <= 200),
  -- Every <every> <unit>s from start_date. last_day: monthly on the last
  -- day of each month (start_date is then a month's last day).
  every            integer not null default 1 check (every between 1 and 366),
  unit             text not null check (unit in ('day', 'week', 'month', 'year')),
  last_day         boolean not null default false,
  start_date       date not null,
  -- Ends on a date, after a number of times, or never.
  end_date         date,
  max_count        integer check (max_count is null or max_count between 1 and 1000),
  -- Add due entries automatically, or ask first.
  auto_add         boolean not null default false,
  paused           boolean not null default false,
  -- Every date up to handled_through has been added or skipped;
  -- times_done counts them. next_due is kept by a trigger.
  handled_through  date,
  times_done       integer not null default 0 check (times_done >= 0),
  next_due         date not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint recurring_rules_end_after_start check (end_date is null or end_date >= start_date),
  constraint recurring_rules_last_day_monthly check (not last_day or unit = 'month'),
  constraint recurring_rules_auto_fixed check (not (auto_add and amount_varies)),
  -- Like transactions: a transfer has two different accounts and no
  -- category or payment mode; money in / out has a category and a mode.
  constraint recurring_rules_shape check (
    (type = 'transfer' and to_account_id is not null and to_account_id <> account_id
       and category_id is null and payment_mode is null)
    or
    (type <> 'transfer' and to_account_id is null and category_id is not null and payment_mode is not null)
  )
);

create index if not exists recurring_rules_user_idx on public.recurring_rules (user_id);
create index if not exists recurring_rules_due_idx on public.recurring_rules (next_due) where not paused;
create index if not exists recurring_rules_category_idx on public.recurring_rules (category_id);
create index if not exists recurring_rules_account_idx on public.recurring_rules (account_id);
create index if not exists recurring_rules_to_account_idx on public.recurring_rules (to_account_id);

alter table public.recurring_rules enable row level security;

drop policy if exists "recurring: select own" on public.recurring_rules;
create policy "recurring: select own"
  on public.recurring_rules for select
  to authenticated
  using (user_id = (select auth.uid()));

-- The accounts must be the user's own, the category a built-in or the
-- user's own of the same type.
drop policy if exists "recurring: insert own" on public.recurring_rules;
create policy "recurring: insert own"
  on public.recurring_rules for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.accounts a where a.id = recurring_rules.account_id and a.user_id = (select auth.uid()))
    and (recurring_rules.to_account_id is null or exists (
      select 1 from public.accounts a where a.id = recurring_rules.to_account_id and a.user_id = (select auth.uid())))
    and (recurring_rules.category_id is null or exists (
      select 1 from public.categories c
      where c.id = recurring_rules.category_id
        and c.type = recurring_rules.type
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "recurring: update own" on public.recurring_rules;
create policy "recurring: update own"
  on public.recurring_rules for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.accounts a where a.id = recurring_rules.account_id and a.user_id = (select auth.uid()))
    and (recurring_rules.to_account_id is null or exists (
      select 1 from public.accounts a where a.id = recurring_rules.to_account_id and a.user_id = (select auth.uid())))
    and (recurring_rules.category_id is null or exists (
      select 1 from public.categories c
      where c.id = recurring_rules.category_id
        and c.type = recurring_rules.type
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "recurring: delete own" on public.recurring_rules;
create policy "recurring: delete own"
  on public.recurring_rules for delete
  to authenticated
  using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.recurring_rules to authenticated;

-- -------------------------------------------------------------
-- 2. Transactions made by a rule
-- -------------------------------------------------------------
alter table public.transactions
  add column if not exists recurring_id uuid references public.recurring_rules(id) on delete set null,
  add column if not exists recurring_date date;

-- One entry per rule and date, however often the job runs.
create unique index if not exists transactions_recurring_once
  on public.transactions (recurring_id, recurring_date)
  where recurring_id is not null;

-- -------------------------------------------------------------
-- 3. Dates
-- -------------------------------------------------------------
-- The first date of a rule's schedule after p_after (the start date if
-- p_after is before it). Months are counted from the start date each time,
-- so the 31st becomes the 30th in short months and the 31st again after.
create or replace function public.recurring_next(
  p_start    date,
  p_unit     text,
  p_every    integer,
  p_last_day boolean,
  p_after    date
)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_step   integer;
  v_k      integer;
  v_months integer;
  v_date   date;
begin
  if p_after < p_start then
    return p_start;
  end if;

  if p_unit in ('day', 'week') then
    v_step := p_every * (case when p_unit = 'week' then 7 else 1 end);
    return p_start + ((p_after - p_start) / v_step + 1) * v_step;
  end if;

  v_months := p_every * (case when p_unit = 'year' then 12 else 1 end);
  v_k := greatest(
    ((extract(year from p_after)::integer - extract(year from p_start)::integer) * 12
      + extract(month from p_after)::integer - extract(month from p_start)::integer) / v_months - 1,
    0);
  loop
    if p_last_day then
      v_date := (date_trunc('month', p_start) + make_interval(months => v_k * v_months + 1) - interval '1 day')::date;
    else
      v_date := (p_start + make_interval(months => v_k * v_months))::date;
    end if;
    if v_date > p_after then
      return v_date;
    end if;
    v_k := v_k + 1;
  end loop;
end;
$$;

grant execute on function public.recurring_next(date, text, integer, boolean, date) to authenticated;

-- Today in the user's time zone (their profile's), India by default.
create or replace function public.user_today(p_user uuid)
returns date
language sql
stable
security invoker
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select p.timezone
       from public.profiles p
      where p.user_id = p_user
        and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p.timezone)),
    'Asia/Kolkata'))::date;
$$;

revoke all on function public.user_today(uuid) from public, anon;
grant execute on function public.user_today(uuid) to authenticated;

-- Keeps next_due right whenever a rule is saved. Resuming a paused rule
-- skips the dates it missed while paused.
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

  new.next_due := public.recurring_next(
    new.start_date, new.unit, new.every, new.last_day,
    greatest(coalesce(new.handled_through, new.start_date - 1), new.start_date - 1));
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists recurring_rules_before_save on public.recurring_rules;
create trigger recurring_rules_before_save
  before insert or update on public.recurring_rules
  for each row execute function public.recurring_rules_before_save();

-- -------------------------------------------------------------
-- 4. Adding due entries of automatic rules
-- -------------------------------------------------------------
-- Adds every due entry of the automatic rules the caller can see, up to
-- today in each user's time zone, and returns how many it added. Called
-- by the app (security invoker: RLS limits it to the user's own rules)
-- and by the hourly server job (run by the database owner: every user's
-- rules). A rule's dates are taken one by one, each at most once.
create or replace function public.post_due_recurring()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r       public.recurring_rules;
  v_today date;
  v_due   date;
  v_done  integer;
  v_n     integer;
  v_total integer := 0;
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
    v_n := 0;
    while v_due <= v_today
      and (r.end_date is null or v_due <= r.end_date)
      and (r.max_count is null or v_done < r.max_count)
      and v_n < 400
    loop
      insert into public.transactions
        (user_id, type, amount_paise, category_id, account_id, to_account_id,
         payment_mode, date, note, recurring_id, recurring_date)
      values
        (r.user_id, r.type, r.amount_paise, r.category_id, r.account_id, r.to_account_id,
         r.payment_mode, v_due, r.note, r.id, v_due)
      on conflict (recurring_id, recurring_date) where recurring_id is not null do nothing;

      v_done := v_done + 1;
      v_n := v_n + 1;
      update public.recurring_rules
         set handled_through = v_due, times_done = v_done
       where id = r.id
      returning next_due into v_due;
    end loop;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end;
$$;

revoke all on function public.post_due_recurring() from public, anon;
grant execute on function public.post_due_recurring() to authenticated;

-- -------------------------------------------------------------
-- 5. Ask-first rules: add or skip the entry due on p_date
-- -------------------------------------------------------------
-- p_action 'add' adds the entry (with p_amount if given, else the rule's
-- amount) and returns its id; 'skip' moves on without adding. Only the
-- rule's next due date can be handled, once: a second click, or another
-- device that got there first, gets 55000.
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
  r    public.recurring_rules;
  v_id uuid;
begin
  if p_action not in ('add', 'skip') then
    raise exception 'Action must be add or skip' using errcode = '22023';
  end if;

  select * into r from public.recurring_rules where id = p_rule for update;
  if not found then
    raise exception 'Recurring payment not found' using errcode = 'P0002';
  end if;
  if r.next_due is distinct from p_date
     or (r.end_date is not null and r.next_due > r.end_date)
     or (r.max_count is not null and r.times_done >= r.max_count) then
    raise exception 'This date was already handled' using errcode = '55000';
  end if;

  if p_action = 'add' then
    insert into public.transactions
      (user_id, type, amount_paise, category_id, account_id, to_account_id,
       payment_mode, date, note, recurring_id, recurring_date)
    values
      (r.user_id, r.type, coalesce(p_amount, r.amount_paise), r.category_id, r.account_id, r.to_account_id,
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
-- 6. Categories and accounts that go away
-- -------------------------------------------------------------
-- Deleting a category: its recurring rules move with its transactions
-- (or to the built-in "Other" of the same type).
create or replace function public.delete_category(p_category_id uuid, p_move_to uuid default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_moved integer := 0;
  v_type  text;
  v_other uuid;
begin
  select type into v_type from public.categories
   where id = p_category_id and user_id = (select auth.uid());
  if not found then
    raise exception 'Category not found, or it is a built-in category'
      using errcode = 'P0002';
  end if;

  if p_move_to is not null then
    if p_move_to = p_category_id then
      raise exception 'Pick a different category to move the transactions to'
        using errcode = '22023';
    end if;

    update public.transactions
       set category_id = p_move_to
     where category_id = p_category_id;
    get diagnostics v_moved = row_count;
  end if;

  select id into v_other from public.categories
   where user_id is null and type = v_type and name = 'Other'
   limit 1;
  update public.recurring_rules
     set category_id = coalesce(p_move_to, v_other)
   where category_id = p_category_id;

  -- Fails with 23503 (foreign key) if transactions still use it.
  delete from public.categories where id = p_category_id;

  return v_moved;
end;
$$;

revoke all on function public.delete_category(uuid, uuid) from public, anon;
grant execute on function public.delete_category(uuid, uuid) to authenticated;

-- Removing an account: its recurring rules move with its entries. A rule
-- that would then move money from an account to itself is deleted, like
-- such transfers. Without an account to move to, the account's rules go
-- with it.
create or replace function public.remove_account(p_account_id uuid, p_move_to uuid default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  v_moved integer := 0;
  v_more  integer := 0;
begin
  if not exists (select 1 from public.accounts where id = p_account_id and user_id = uid) then
    raise exception 'Account not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.accounts where user_id = uid and id <> p_account_id) then
    raise exception 'You need at least one account' using errcode = '22023';
  end if;

  if p_move_to is not null then
    if p_move_to = p_account_id or not exists (
      select 1 from public.accounts where id = p_move_to and user_id = uid
    ) then
      raise exception 'Pick a different account to move the entries to' using errcode = '22023';
    end if;

    delete from public.transactions
     where type = 'transfer'
       and ((account_id = p_account_id and to_account_id = p_move_to)
         or (account_id = p_move_to and to_account_id = p_account_id));

    update public.transactions set account_id = p_move_to where account_id = p_account_id;
    get diagnostics v_moved = row_count;
    update public.transactions set to_account_id = p_move_to where to_account_id = p_account_id;
    get diagnostics v_more = row_count;
    v_moved := v_moved + v_more;

    delete from public.recurring_rules
     where type = 'transfer'
       and ((account_id = p_account_id and to_account_id = p_move_to)
         or (account_id = p_move_to and to_account_id = p_account_id));
    update public.recurring_rules set account_id = p_move_to where account_id = p_account_id;
    update public.recurring_rules set to_account_id = p_move_to where to_account_id = p_account_id;
  else
    delete from public.recurring_rules
     where account_id = p_account_id or to_account_id = p_account_id;
  end if;

  -- Fails with 23503 (foreign key) if entries still use it.
  delete from public.accounts where id = p_account_id;
  return v_moved;
end;
$$;

revoke all on function public.remove_account(uuid, uuid) from public, anon;
grant execute on function public.remove_account(uuid, uuid) to authenticated;

-- Deleting your account removes your recurring rules too (before the
-- accounts and categories they point to).
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  delete from public.transactions    where user_id = uid;
  delete from public.recurring_rules where user_id = uid;
  delete from public.profiles        where user_id = uid;
  delete from public.user_settings   where user_id = uid;
  delete from public.accounts        where user_id = uid;
  delete from public.categories      where user_id = uid;
  delete from auth.users             where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

commit;

-- -------------------------------------------------------------
-- 7. The hourly server job
-- -------------------------------------------------------------
-- Supabase Cron (pg_cron) runs post_due_recurring() at 7 minutes past
-- every hour, so each user's entries are added soon after midnight in
-- their own time zone. Scheduling the same job name again replaces it.
-- Where pg_cron isn't available, entries are added when the app opens.
do $$
begin
  if exists (select 1 from pg_catalog.pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    execute $job$ select cron.schedule('rupee-radar-recurring', '7 * * * *', 'select public.post_due_recurring()') $job$;
  else
    raise notice 'pg_cron is not available here: recurring entries are added when the app opens';
  end if;
end;
$$;
