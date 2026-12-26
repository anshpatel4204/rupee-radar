-- =============================================================
-- Rupee Radar v4.1: budgets
-- Run once on an existing project, after the v3.4 migration
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once.
--
-- What it does
-- 1. budgets: a monthly limit on money out, either for all of it (no
--    category) or for one money-out category. A limit holds from its
--    start month until a later row of the same budget replaces it, so a
--    change leaves the months before it as they were. A row with no
--    amount ends the budget from that month.
-- 2. set_budget(): sets, changes or removes a budget from this month
--    on (this month in the person's time zone).
-- A category's budgets go when the category is deleted.
-- =============================================================

begin;

-- -------------------------------------------------------------
-- 1. Budgets
-- -------------------------------------------------------------
create table if not exists public.budgets (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- null: all money out together (the monthly total)
  category_id   uuid references public.categories(id) on delete cascade,
  -- null: no budget from this month on
  amount_paise  bigint check (amount_paise is null or (amount_paise > 0 and amount_paise <= 100000000000)),
  -- the first day of the month the limit starts in
  start_month   date not null check (extract(day from start_month) = 1),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint budgets_one_a_month unique nulls not distinct (user_id, category_id, start_month)
);

alter table public.budgets enable row level security;

drop policy if exists "budgets: select own" on public.budgets;
create policy "budgets: select own"
  on public.budgets for select
  to authenticated
  using (user_id = (select auth.uid()));

-- The category, when there is one, is a money-out category: a built-in or
-- the user's own.
drop policy if exists "budgets: insert own" on public.budgets;
create policy "budgets: insert own"
  on public.budgets for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (budgets.category_id is null or exists (
      select 1 from public.categories c
      where c.id = budgets.category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "budgets: update own" on public.budgets;
create policy "budgets: update own"
  on public.budgets for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (budgets.category_id is null or exists (
      select 1 from public.categories c
      where c.id = budgets.category_id
        and c.type = 'expense'
        and (c.user_id is null or c.user_id = (select auth.uid()))))
  );

drop policy if exists "budgets: delete own" on public.budgets;
create policy "budgets: delete own"
  on public.budgets for delete
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.budgets from anon;
grant select, insert, update, delete on public.budgets to authenticated;

-- -------------------------------------------------------------
-- 2. Setting a budget from this month on
-- -------------------------------------------------------------
-- p_category null: the monthly total. p_amount_paise null: remove it.
-- Months before this one keep the limit they had.
create or replace function public.set_budget(p_category uuid, p_amount_paise bigint)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_month  date;
  v_before bigint;
  v_had    boolean;
begin
  if v_user is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_amount_paise is not null and (p_amount_paise <= 0 or p_amount_paise > 100000000000) then
    raise exception 'A budget is more than 0' using errcode = '22023', hint = 'budget_amount';
  end if;
  v_month := date_trunc('month', public.user_today(v_user))::date;

  -- What the budget was before this month.
  select b.amount_paise, true into v_before, v_had
    from public.budgets b
   where b.user_id = v_user
     and b.category_id is not distinct from p_category
     and b.start_month < v_month
   order by b.start_month desc
   limit 1;
  v_had := coalesce(v_had, false);

  if (v_had and v_before is not distinct from p_amount_paise)
     or (not v_had and p_amount_paise is null) then
    -- The same as before this month: this month needs no row of its own.
    delete from public.budgets b
     where b.user_id = v_user
       and b.category_id is not distinct from p_category
       and b.start_month = v_month;
  else
    insert into public.budgets (user_id, category_id, amount_paise, start_month)
    values (v_user, p_category, p_amount_paise, v_month)
    on conflict (user_id, category_id, start_month)
    do update set amount_paise = excluded.amount_paise, updated_at = now();
  end if;

  -- Nothing set for a later month (after a time zone change) can override it.
  delete from public.budgets b
   where b.user_id = v_user
     and b.category_id is not distinct from p_category
     and b.start_month > v_month;
end;
$$;

revoke all on function public.set_budget(uuid, bigint) from public, anon;
grant execute on function public.set_budget(uuid, bigint) to authenticated;

commit;
