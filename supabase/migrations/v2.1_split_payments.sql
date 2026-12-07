-- =============================================================
-- Rupee Radar v2.1 (step 4): split payments
-- Run once on an existing project, after v2.1_accounts.sql
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once.
--
-- One purchase paid two or more ways (₹200 in cash + ₹300 by UPI), or
-- money received two ways, is saved as linked entries: each part is a
-- normal transaction on its own account, and they share a split_id,
-- type, category, date and note. Balances, charts and totals need no
-- change; the app shows the parts as one row.
-- =============================================================

begin;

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

commit;
