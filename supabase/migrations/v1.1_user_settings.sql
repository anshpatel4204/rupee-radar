-- =============================================================
-- Rupee Radar v1.1: starting balance for carry forward
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from schema.sql. Safe to run more than once.
-- =============================================================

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
