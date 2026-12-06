-- =============================================================
-- Rupee Radar v2.1: accounts and transfers
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get all of this from schema.sql and seed.sql.
-- Safe to run more than once.
--
-- What it does
--   1. accounts: where money sits (cash, bank, wallet, savings,
--      credit card), each with its own starting balance.
--   2. transactions get an account, and a new type, 'transfer', for
--      money moved between your own accounts (no category; it is
--      neither money in nor money out).
--   3. Existing data: every user gets a "Cash" and a "Bank account".
--      Cash-paid entries go to Cash, the rest to Bank account. The old
--      single starting balance becomes Bank account's.
--      "Cash withdrawal" entries become Bank account → Cash transfers.
--      "Transfer in" entries become transfers from a new "Other account"
--      (rename it to the real one), into Cash or Bank account.
--      Then those two built-in categories are removed.
--   4. Balances per account (account_monthly), starting balances saved in
--      one step (set_starting_balances), removing an account safely
--      (remove_account), a default account on the profile.
--
-- user_settings.opening_balance_paise is no longer used by the app (the
-- accounts hold the starting balances now). It is left in place so an
-- older copy of the app keeps working until the new one is deployed.
-- =============================================================

begin;

-- -------------------------------------------------------------
-- 1. Accounts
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
-- 2. Transactions: an account, and transfers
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
-- 3. Existing data
-- -------------------------------------------------------------
-- (Runs as the database owner, so row level security doesn't apply here.)

-- Cash and Bank account for every user.
insert into public.accounts (user_id, name, type, color)
select u.id, a.name, a.type, a.color
from auth.users u
cross join (values ('Cash', 'cash', '#1F7A5C'), ('Bank account', 'bank', '#3E7CB1')) as a(name, type, color)
where not exists (select 1 from public.accounts x where x.user_id = u.id)
on conflict (user_id, lower(name)) do nothing;

-- The old single starting balance becomes Bank account's. Only for bank
-- accounts created just now (now() is this transaction's start time), so
-- running the file again never overwrites a balance set since.
update public.accounts a
   set opening_balance_paise = s.opening_balance_paise
  from public.user_settings s
 where a.user_id = s.user_id
   and a.type = 'bank'
   and lower(a.name) = 'bank account'
   and a.created_at = now()
   and s.opening_balance_paise <> 0;

-- Each entry goes to Cash (paid in cash) or Bank account (everything else).
update public.transactions t
   set account_id = a.id
  from public.accounts a
 where t.account_id is null
   and a.user_id = t.user_id
   and a.type = case when t.payment_mode = 'cash' then 'cash' else 'bank' end
   and lower(a.name) = case when t.payment_mode = 'cash' then 'cash' else 'bank account' end;

-- "Cash withdrawal" (money out) → transfer from Bank account to Cash.
update public.transactions t
   set type = 'transfer',
       account_id = bank.id,
       to_account_id = cash.id,
       category_id = null,
       payment_mode = null
  from public.categories c, public.accounts bank, public.accounts cash
 where c.id = t.category_id
   and c.user_id is null and c.name = 'Cash withdrawal' and c.type = 'expense'
   and bank.user_id = t.user_id and lower(bank.name) = 'bank account'
   and cash.user_id = t.user_id and lower(cash.name) = 'cash';

-- "Transfer in" (money in) came from an account the app doesn't know yet.
insert into public.accounts (user_id, name, type, color)
select distinct t.user_id, 'Other account', 'bank', '#7A7486'
from public.transactions t
join public.categories c on c.id = t.category_id
where c.user_id is null and c.name = 'Transfer in' and c.type = 'income'
on conflict (user_id, lower(name)) do nothing;

update public.transactions t
   set type = 'transfer',
       to_account_id = t.account_id,
       account_id = other.id,
       category_id = null,
       payment_mode = null
  from public.categories c, public.accounts other
 where c.id = t.category_id
   and c.user_id is null and c.name = 'Transfer in' and c.type = 'income'
   and other.user_id = t.user_id and lower(other.name) = 'other account';

-- Transfers replace these two built-in categories.
delete from public.categories c
 where c.user_id is null
   and ((c.name = 'Cash withdrawal' and c.type = 'expense') or (c.name = 'Transfer in' and c.type = 'income'))
   and not exists (select 1 from public.transactions t where t.category_id = c.id);

-- -------------------------------------------------------------
-- 4. Rules for transactions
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
-- 5. Views
-- -------------------------------------------------------------
-- monthly_totals already counts only money in and money out, so
-- transfers stay out of it. category_usage skips transfers (no category).
create or replace view public.category_usage
with (security_invoker = true) as
select
  category_id,
  count(*)::integer as transaction_count
from public.transactions
where category_id is not null
group by category_id;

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
-- 6. Functions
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

-- Delete my account: accounts go too (after the transactions that use them).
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

-- -------------------------------------------------------------
-- 7. Profile: default account for new entries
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

commit;
