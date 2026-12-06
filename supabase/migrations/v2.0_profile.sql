-- =============================================================
-- Rupee Radar v2.0: profile
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from schema.sql. Safe to run more than once.
--
-- Adds the profiles table (name, defaults for new transactions and
-- display preferences), start_fresh() and delete_my_account().
-- Changes no existing data.
-- =============================================================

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
