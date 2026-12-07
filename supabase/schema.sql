-- =============================================================
-- Rupee Radar — database schema (Supabase / Postgres 15+)
-- Run this once in Supabase: SQL Editor → New query → paste → Run.
-- Then run seed.sql to add the default categories.
-- =============================================================

-- -------------------------------------------------------------
-- Categories
-- user_id = null  → built-in default, visible to every user
-- user_id = <id>  → custom category owned by that user (v1.1)
-- -------------------------------------------------------------
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 40),
  type        text not null check (type in ('income', 'expense')),
  color       text not null default '#7A7486' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  icon        text check (icon is null or char_length(icon) <= 40),
  created_at  timestamptz not null default now(),
  unique nulls not distinct (user_id, name, type)
);

alter table public.categories enable row level security;

drop policy if exists "categories: read defaults and own" on public.categories;
create policy "categories: read defaults and own"
  on public.categories for select
  to authenticated
  using (user_id is null or user_id = (select auth.uid()));

drop policy if exists "categories: insert own" on public.categories;
create policy "categories: insert own"
  on public.categories for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "categories: update own" on public.categories;
create policy "categories: update own"
  on public.categories for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "categories: delete own" on public.categories;
create policy "categories: delete own"
  on public.categories for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- -------------------------------------------------------------
-- Transactions
-- Amounts are stored in paise (integer) to avoid float errors.
-- ₹1,250.50 → 125050
-- -------------------------------------------------------------
create table if not exists public.transactions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id   uuid not null references public.categories(id) on delete restrict,
  type          text not null check (type in ('income', 'expense')),
  amount_paise  bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  date          date not null,
  payment_mode  text not null default 'upi' check (payment_mode in ('upi', 'cash', 'card', 'bank')),
  note          text check (note is null or char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, date desc, created_at desc);

create index if not exists transactions_category_idx
  on public.transactions (category_id);

alter table public.transactions enable row level security;

drop policy if exists "transactions: read own" on public.transactions;
create policy "transactions: read own"
  on public.transactions for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Insert/update also check the category:
--   * it must be a default or the user's own category
--     (a foreign key check alone ignores RLS, so without this a user
--      could attach another user's category id), and
--   * its type must match the transaction type.
drop policy if exists "transactions: insert own" on public.transactions;
create policy "transactions: insert own"
  on public.transactions for insert
  to authenticated
  with check (
    transactions.user_id = (select auth.uid())
    and exists (
      select 1 from public.categories c
      where c.id = transactions.category_id
        and c.type = transactions.type
        and (c.user_id is null or c.user_id = (select auth.uid()))
    )
  );

drop policy if exists "transactions: update own" on public.transactions;
create policy "transactions: update own"
  on public.transactions for update
  to authenticated
  using (transactions.user_id = (select auth.uid()))
  with check (
    transactions.user_id = (select auth.uid())
    and exists (
      select 1 from public.categories c
      where c.id = transactions.category_id
        and c.type = transactions.type
        and (c.user_id is null or c.user_id = (select auth.uid()))
    )
  );

drop policy if exists "transactions: delete own" on public.transactions;
create policy "transactions: delete own"
  on public.transactions for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- Keep updated_at current
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists transactions_set_updated_at on public.transactions;
create trigger transactions_set_updated_at
  before update on public.transactions
  for each row execute function public.set_updated_at();

-- -------------------------------------------------------------
-- Monthly totals (for the trend line chart in v1.2)
-- security_invoker = true makes the view respect RLS.
-- Without it the view runs as its owner and would expose
-- every user's totals.
-- -------------------------------------------------------------
create or replace view public.monthly_totals
with (security_invoker = true) as
select
  user_id,
  date_trunc('month', date)::date                                    as month,
  coalesce(sum(amount_paise) filter (where type = 'income'), 0)      as income_paise,
  coalesce(sum(amount_paise) filter (where type = 'expense'), 0)     as expense_paise
from public.transactions
group by user_id, date_trunc('month', date);

-- -------------------------------------------------------------
-- API access: signed-in users only. Anonymous visitors get nothing.
-- -------------------------------------------------------------
revoke all on public.categories     from anon;
revoke all on public.transactions   from anon;
revoke all on public.monthly_totals from anon;

grant select, insert, update, delete on public.categories   to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
grant select                         on public.monthly_totals to authenticated;

-- -------------------------------------------------------------
-- User settings: starting balance for carry forward (v1.1)
-- -------------------------------------------------------------
-- One row per user.
--   start_month:           first day of the month tracking starts from.
--                          Transactions before it are not carried forward.
--   opening_balance_paise: no longer used since v2.1 (each account has its
--                          own starting balance); kept for older app copies.
create table if not exists public.user_settings (
  user_id                uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  opening_balance_paise  bigint not null default 0
                         check (opening_balance_paise between -100000000000 and 100000000000),
  start_month            date not null default date_trunc('month', current_date)::date
                         check (extract(day from start_month) = 1),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "user_settings: read own" on public.user_settings;
create policy "user_settings: read own"
  on public.user_settings for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "user_settings: insert own" on public.user_settings;
create policy "user_settings: insert own"
  on public.user_settings for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "user_settings: update own" on public.user_settings;
create policy "user_settings: update own"
  on public.user_settings for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "user_settings: delete own" on public.user_settings;
create policy "user_settings: delete own"
  on public.user_settings for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists user_settings_set_updated_at on public.user_settings;
create trigger user_settings_set_updated_at
  before update on public.user_settings
  for each row execute function public.set_updated_at();

revoke all on public.user_settings from anon;
grant select, insert, update, delete on public.user_settings to authenticated;

-- -------------------------------------------------------------
-- Custom categories: usage counts and safe delete (v1.2)
-- -------------------------------------------------------------
-- How many of the signed-in user's transactions use each category.
-- security_invoker = true makes the view respect RLS on transactions.
create or replace view public.category_usage
with (security_invoker = true) as
select
  category_id,
  count(*)::integer as transaction_count
from public.transactions
where category_id is not null -- transfers have no category
group by category_id;

revoke all on public.category_usage from anon;
grant select on public.category_usage to authenticated;

-- Delete one of your own categories. If p_move_to is given, its
-- transactions are moved there first. Both steps run in one transaction:
-- if either fails, nothing changes.
--
-- security invoker: runs with the caller's rights, so RLS still applies.
--   * only your own transactions are moved
--   * the target must be a default or your own category of the same type
--     (enforced by the transactions update policy)
--   * only your own category can be deleted (categories delete policy)
-- Returns the number of transactions moved.
create or replace function public.delete_category(p_category_id uuid, p_move_to uuid default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_moved integer := 0;
begin
  if not exists (
    select 1 from public.categories
    where id = p_category_id and user_id = (select auth.uid())
  ) then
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

  -- Fails with 23503 (foreign key) if transactions still use it.
  delete from public.categories where id = p_category_id;

  return v_moved;
end;
$$;

revoke all on function public.delete_category(uuid, uuid) from public, anon;
grant execute on function public.delete_category(uuid, uuid) to authenticated;

-- -------------------------------------------------------------
-- Search across all months (v1.4)
-- -------------------------------------------------------------
-- Find the signed-in user's transactions whose note or category name
-- contains p_query (any case), or whose amount is in
-- [p_amount_min, p_amount_max] paise. Newest first, at most 500 rows.
--
-- security invoker: runs with the caller's rights, so RLS limits it to
-- their own transactions and the categories they can see.
-- % and _ in the query are escaped, so they match literally.
-- search_transactions() is defined further down, after split payments
-- (it also finds a split by its total).

-- -------------------------------------------------------------
-- Profile, start fresh, delete account (v2.0)
-- -------------------------------------------------------------
-- Name and preferences, one row per user. Kept apart from user_settings:
-- a user_settings row means "the starting balance was set", and saving a
-- name must not create one.
create table if not exists public.profiles (
  user_id                      uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name                 text check (display_name is null or char_length(display_name) between 1 and 60),
  default_payment_mode         text check (default_payment_mode is null or default_payment_mode in ('upi', 'cash', 'card', 'bank')),
  default_expense_category_id  uuid references public.categories(id) on delete set null,
  default_income_category_id   uuid references public.categories(id) on delete set null,
  number_format                text not null default 'indian' check (number_format in ('indian', 'international')),
  date_format                  text not null default 'd_mon_yyyy' check (date_format in ('d_mon_yyyy', 'dd_mm_yyyy', 'yyyy_mm_dd')),
  theme                        text not null default 'system' check (theme in ('system', 'light', 'dark')),
  language                     text not null default 'en' check (language in ('en', 'hi', 'gu')),
  timezone                     text not null default 'Asia/Kolkata' check (char_length(timezone) between 1 and 64),
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own"
  on public.profiles for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Default categories must be ones the user can see (built-in or their own)
-- and of the right type, the same rule transactions follow.
drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own"
  on public.profiles for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (default_expense_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_expense_category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_income_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_income_category_id
        and c.type = 'income'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (default_expense_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_expense_category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_income_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_income_category_id
        and c.type = 'income'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "profiles: delete own" on public.profiles;
create policy "profiles: delete own"
  on public.profiles for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

revoke all on public.profiles from anon;
grant select, insert, update, delete on public.profiles to authenticated;

-- Start fresh: delete all of the caller's transactions, keep everything
-- else. security invoker, so RLS still limits it to their own rows.
-- Returns how many transactions were deleted.
create or replace function public.start_fresh()
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deleted integer;
begin
  delete from public.transactions where user_id = (select auth.uid());
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

revoke all on function public.start_fresh() from public, anon;
grant execute on function public.start_fresh() to authenticated;

-- Delete the caller's account and everything in it. security definer,
-- because only the database owner may delete from auth.users; the
-- function only ever touches rows of auth.uid(), never an id passed in.
-- Transactions go first: their category and account links are
-- "on delete restrict".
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
  delete from public.transactions  where user_id = uid;
  delete from public.profiles      where user_id = uid;
  delete from public.user_settings where user_id = uid;
  delete from public.accounts      where user_id = uid;
  delete from public.categories    where user_id = uid;
  delete from auth.users           where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- =============================================================
-- Accounts and transfers (v2.1)
-- =============================================================
-- Where money sits (cash, bank, wallet, savings, credit card), and
-- transfers between your own accounts. See migrations/v2.1_accounts.sql
-- for how an existing project's data is moved over.

-- -------------------------------------------------------------
-- Accounts
-- -------------------------------------------------------------
create table if not exists public.accounts (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name                   text not null check (char_length(btrim(name)) between 1 and 40),
  type                   text not null check (type in ('cash', 'bank', 'wallet', 'savings', 'credit_card')),
  color                  text not null default '#3E7CB1' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  -- Balance at the start of the tracking month (user_settings.start_month).
  -- For a credit card a negative number is the amount owed.
  opening_balance_paise  bigint not null default 0
                         check (opening_balance_paise between -100000000000 and 100000000000),
  credit_limit_paise     bigint check (credit_limit_paise is null or credit_limit_paise between 1 and 100000000000),
  archived               boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint accounts_limit_only_for_cards check (type = 'credit_card' or credit_limit_paise is null)
);

create unique index if not exists accounts_user_name_key on public.accounts (user_id, lower(name));

alter table public.accounts enable row level security;

drop policy if exists "accounts: read own" on public.accounts;
create policy "accounts: read own"
  on public.accounts for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "accounts: insert own" on public.accounts;
create policy "accounts: insert own"
  on public.accounts for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "accounts: update own" on public.accounts;
create policy "accounts: update own"
  on public.accounts for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "accounts: delete own" on public.accounts;
create policy "accounts: delete own"
  on public.accounts for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop trigger if exists accounts_set_updated_at on public.accounts;
create trigger accounts_set_updated_at
  before update on public.accounts
  for each row execute function public.set_updated_at();

revoke all on public.accounts from anon;
grant select, insert, update, delete on public.accounts to authenticated;

-- Make sure the signed-in user has accounts: a new user gets "Cash" and
-- "Bank account". Does nothing if they already have any.
create or replace function public.ensure_accounts()
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if not exists (select 1 from public.accounts where user_id = uid) then
    insert into public.accounts (user_id, name, type, color) values
      (uid, 'Cash',         'cash', '#1F7A5C'),
      (uid, 'Bank account', 'bank', '#3E7CB1')
    on conflict (user_id, lower(name)) do nothing;
  end if;
end;
$$;

revoke all on function public.ensure_accounts() from public, anon;
grant execute on function public.ensure_accounts() to authenticated;

-- -------------------------------------------------------------
-- Transactions: an account, and transfers
-- -------------------------------------------------------------
alter table public.transactions
  add column if not exists account_id    uuid references public.accounts(id) on delete restrict,
  add column if not exists to_account_id uuid references public.accounts(id) on delete restrict;

alter table public.transactions alter column category_id  drop not null;
alter table public.transactions alter column payment_mode drop not null;

alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions
  add constraint transactions_type_check check (type in ('income', 'expense', 'transfer'));

create index if not exists transactions_account_idx    on public.transactions (account_id);
create index if not exists transactions_to_account_idx on public.transactions (to_account_id);

-- -------------------------------------------------------------
-- Rules for transactions
-- -------------------------------------------------------------
-- An entry saved without an account (an older copy of the app) goes to
-- the user's first Cash account when paid in cash, otherwise their first
-- bank account.
create or replace function public.transactions_fill_account()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.account_id is null then
    perform public.ensure_accounts();
    select a.id into new.account_id
      from public.accounts a
     where a.user_id = new.user_id and not a.archived
     order by (a.type = case when new.payment_mode = 'cash' then 'cash' else 'bank' end) desc, a.created_at
     limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_fill_account on public.transactions;
create trigger transactions_fill_account
  before insert on public.transactions
  for each row execute function public.transactions_fill_account();

alter table public.transactions alter column account_id set not null;

-- Money in / out: a category and a payment mode, no second account.
-- Transfer: from account_id to a different to_account_id, no category.
alter table public.transactions drop constraint if exists transactions_shape_check;
alter table public.transactions
  add constraint transactions_shape_check check (
    (type = 'transfer'
      and to_account_id is not null and to_account_id <> account_id
      and category_id is null)
    or
    (type <> 'transfer'
      and to_account_id is null
      and category_id is not null and payment_mode is not null)
  );

-- Insert/update: the account(s) must be the user's own, and for money in /
-- out the category must be a default or the user's own, of the same type.
drop policy if exists "transactions: insert own" on public.transactions;
create policy "transactions: insert own"
  on public.transactions for insert
  to authenticated
  with check (
    transactions.user_id = (select auth.uid())
    and exists (
      select 1 from public.accounts a
      where a.id = transactions.account_id and a.user_id = (select auth.uid())
    )
    and (
      (transactions.type = 'transfer' and exists (
        select 1 from public.accounts a
        where a.id = transactions.to_account_id and a.user_id = (select auth.uid())))
      or
      (transactions.type <> 'transfer' and exists (
        select 1 from public.categories c
        where c.id = transactions.category_id
          and c.type = transactions.type
          and (c.user_id is null or c.user_id = (select auth.uid()))))
    )
  );

drop policy if exists "transactions: update own" on public.transactions;
create policy "transactions: update own"
  on public.transactions for update
  to authenticated
  using (transactions.user_id = (select auth.uid()))
  with check (
    transactions.user_id = (select auth.uid())
    and exists (
      select 1 from public.accounts a
      where a.id = transactions.account_id and a.user_id = (select auth.uid())
    )
    and (
      (transactions.type = 'transfer' and exists (
        select 1 from public.accounts a
        where a.id = transactions.to_account_id and a.user_id = (select auth.uid())))
      or
      (transactions.type <> 'transfer' and exists (
        select 1 from public.categories c
        where c.id = transactions.category_id
          and c.type = transactions.type
          and (c.user_id is null or c.user_id = (select auth.uid()))))
    )
  );

-- -------------------------------------------------------------
-- Views
-- -------------------------------------------------------------
-- How much each account changed in each month: money in adds, money out
-- takes away, a transfer takes from one account and adds to the other.
-- Balance at the end of a month = starting balance + the changes from the
-- tracking start month up to that month.
create or replace view public.account_monthly
with (security_invoker = true) as
select
  user_id,
  account_id,
  month,
  sum(change_paise)::bigint as change_paise,
  count(*)::integer         as transaction_count
from (
  select user_id, account_id, date_trunc('month', date)::date as month,
         case when type = 'income' then amount_paise else -amount_paise end as change_paise
  from public.transactions
  union all
  select user_id, to_account_id, date_trunc('month', date)::date, amount_paise
  from public.transactions
  where type = 'transfer'
) as moves
group by user_id, account_id, month;

revoke all on public.account_monthly from anon;
grant select on public.account_monthly to authenticated;

-- -------------------------------------------------------------
-- Functions
-- -------------------------------------------------------------
-- Save the tracking start month and every account's starting balance in
-- one go: all of it is saved, or none of it.
--   p_balances: [{ "account_id": "…", "opening_balance_paise": 250000 }, …]
create or replace function public.set_starting_balances(p_start_month date, p_balances jsonb default '[]'::jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid  uuid := auth.uid();
  item jsonb;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if p_start_month is null or extract(day from p_start_month) <> 1 then
    raise exception 'The start month must be the first day of a month' using errcode = '22023';
  end if;

  insert into public.user_settings (user_id, start_month)
  values (uid, p_start_month)
  on conflict (user_id) do update set start_month = excluded.start_month;

  for item in select value from jsonb_array_elements(coalesce(p_balances, '[]'::jsonb)) loop
    update public.accounts
       set opening_balance_paise = (item ->> 'opening_balance_paise')::bigint
     where id = (item ->> 'account_id')::uuid
       and user_id = uid;
    if not found then
      raise exception 'Account not found' using errcode = 'P0002';
    end if;
  end loop;
end;
$$;

revoke all on function public.set_starting_balances(date, jsonb) from public, anon;
grant execute on function public.set_starting_balances(date, jsonb) to authenticated;

-- Remove one of your accounts. If p_move_to is given, its entries move
-- there first (transfers between the two accounts are removed, as they
-- would be transfers to itself). One transaction: all or nothing.
-- security invoker, so RLS still decides what can be moved and deleted.
-- Returns the number of entries moved.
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
  end if;

  -- Fails with 23503 (foreign key) if entries still use it.
  delete from public.accounts where id = p_account_id;
  return v_moved;
end;
$$;

revoke all on function public.remove_account(uuid, uuid) from public, anon;
grant execute on function public.remove_account(uuid, uuid) to authenticated;

-- -------------------------------------------------------------
-- Profile: default account for new entries
-- -------------------------------------------------------------
alter table public.profiles
  add column if not exists default_account_id uuid references public.accounts(id) on delete set null;

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own"
  on public.profiles for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (default_expense_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_expense_category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_income_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_income_category_id
        and c.type = 'income'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_account_id is null or exists (
      select 1 from public.accounts a
      where a.id = default_account_id and a.user_id = (select auth.uid())))
  );

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own"
  on public.profiles for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (default_expense_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_expense_category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_income_category_id is null or exists (
      select 1 from public.categories c
      where c.id = default_income_category_id
        and c.type = 'income'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
    and (default_account_id is null or exists (
      select 1 from public.accounts a
      where a.id = default_account_id and a.user_id = (select auth.uid())))
  );

-- -------------------------------------------------------------
-- Split payments (v2.1)
-- -------------------------------------------------------------
-- One purchase paid two or more ways (₹200 in cash + ₹300 by UPI), or
-- money received two ways, is saved as linked entries: each part is a
-- normal transaction on its own account, and they share a split_id,
-- type, category, date and note. The app shows the parts as one row.

alter table public.transactions
  add column if not exists split_id uuid;

-- Only money in / out can be split, not transfers.
alter table public.transactions drop constraint if exists transactions_split_money_only;
alter table public.transactions
  add constraint transactions_split_money_only
  check (split_id is null or type in ('income', 'expense'));

create index if not exists transactions_split_idx
  on public.transactions (split_id)
  where split_id is not null;

-- Save one entry, or one split of 2 to 5 parts, in place of an existing
-- entry (p_replace_id) or split (p_replace_split), all in one go: either
-- everything is saved or nothing changes. Used to add a split, edit one,
-- and turn a single entry into a split and back.
--
-- p_rows: [{ type, amount_paise, category_id, account_id, to_account_id,
--            payment_mode, date, note }, ...]
-- Returns the split's id (kept when a split is edited), or null for a
-- single entry. Security invoker: RLS and the insert policy apply to every
-- row, so only the user's own entries, accounts and categories are used.
create or replace function public.save_entries(
  p_rows          jsonb,
  p_replace_split uuid default null,
  p_replace_id    uuid default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count   integer;
  v_first   jsonb;
  v_split   uuid;
  v_created timestamptz;
  v_removed integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Rows must be a list' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_rows);
  if v_count < 1 or v_count > 5 then
    raise exception 'Save between 1 and 5 parts' using errcode = '22023';
  end if;

  v_first := p_rows -> 0;
  if v_count > 1 then
    if coalesce(v_first ->> 'type', '') not in ('income', 'expense') or exists (
      select 1
      from jsonb_array_elements(p_rows) as e(row)
      where e.row ->> 'type' is distinct from v_first ->> 'type'
         or e.row ->> 'category_id' is distinct from v_first ->> 'category_id'
         or e.row ->> 'date' is distinct from v_first ->> 'date'
         or coalesce(e.row ->> 'note', '') <> coalesce(v_first ->> 'note', '')
    ) then
      raise exception 'The parts of a split share type, category, date and note' using errcode = '22023';
    end if;
    v_split := coalesce(p_replace_split, gen_random_uuid());
  end if;

  -- Remove what is replaced, keeping its place in the day's list.
  if p_replace_split is not null then
    select min(created_at) into v_created
    from public.transactions
    where split_id = p_replace_split;

    delete from public.transactions where split_id = p_replace_split;
    get diagnostics v_removed = row_count;
    if v_removed = 0 then
      raise exception 'Split not found' using errcode = 'P0002';
    end if;
  end if;

  if p_replace_id is not null then
    select coalesce(v_created, created_at) into v_created
    from public.transactions
    where id = p_replace_id;

    delete from public.transactions where id = p_replace_id;
    get diagnostics v_removed = row_count;
    if v_removed = 0 then
      raise exception 'Transaction not found' using errcode = 'P0002';
    end if;
  end if;

  -- Parts keep their order (a microsecond apart).
  insert into public.transactions
    (type, amount_paise, category_id, account_id, to_account_id,
     payment_mode, date, note, split_id, created_at)
  select
    e.row ->> 'type',
    (e.row ->> 'amount_paise')::bigint,
    nullif(e.row ->> 'category_id', '')::uuid,
    nullif(e.row ->> 'account_id', '')::uuid,
    nullif(e.row ->> 'to_account_id', '')::uuid,
    e.row ->> 'payment_mode',
    (e.row ->> 'date')::date,
    nullif(btrim(coalesce(e.row ->> 'note', '')), ''),
    v_split,
    coalesce(v_created, now()) + (e.ord - 1) * interval '1 microsecond'
  from jsonb_array_elements(p_rows) with ordinality as e(row, ord);

  return v_split;
end;
$$;

revoke all on function public.save_entries(jsonb, uuid, uuid) from public, anon;
grant execute on function public.save_entries(jsonb, uuid, uuid) to authenticated;

-- Search: an amount also finds a split by its total (₹500 finds
-- ₹200 cash + ₹300 UPI).
create or replace function public.search_transactions(
  p_query      text,
  p_amount_min bigint  default null,
  p_amount_max bigint  default null,
  p_limit      integer default 200
)
returns setof public.transactions
language sql
stable
security invoker
set search_path = ''
as $$
  with term as (
    select nullif(btrim(coalesce(p_query, '')), '') as value
  ),
  pattern as (
    select
      value,
      '%' || replace(replace(replace(value, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat
    from term
  ),
  split_totals as (
    select split_id, sum(amount_paise) as total
    from public.transactions
    where split_id is not null
    group by split_id
  )
  select t.*
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  left join split_totals s on s.split_id = t.split_id
  cross join pattern p
  where p.value is not null
    and char_length(p.value) <= 100
    and (
      t.note ilike p.pat
      or c.name ilike p.pat
      or (p_amount_min is not null
          and (t.amount_paise between p_amount_min and coalesce(p_amount_max, p_amount_min)
               or s.total between p_amount_min and coalesce(p_amount_max, p_amount_min)))
    )
  order by t.date desc, t.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.search_transactions(text, bigint, bigint, integer) from public, anon;
grant execute on function public.search_transactions(text, bigint, bigint, integer) to authenticated;
