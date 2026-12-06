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
--   opening_balance_paise: money the user had (bank + cash) at the start
--                          of start_month. Negative = started in debt.
--   start_month:           first day of the month tracking starts from.
--                          Transactions before it are not carried forward.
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
  )
  select t.*
  from public.transactions t
  left join public.categories c on c.id = t.category_id
  cross join pattern p
  where p.value is not null
    and char_length(p.value) <= 100
    and (
      t.note ilike p.pat
      or c.name ilike p.pat
      or (p_amount_min is not null
          and t.amount_paise between p_amount_min and coalesce(p_amount_max, p_amount_min))
    )
  order by t.date desc, t.created_at desc
  limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke all on function public.search_transactions(text, bigint, bigint, integer) from public, anon;
grant execute on function public.search_transactions(text, bigint, bigint, integer) to authenticated;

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
-- Transactions go first: their category link is "on delete restrict".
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
  delete from public.categories    where user_id = uid;
  delete from auth.users           where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
