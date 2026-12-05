-- =============================================================
-- Rupee Radar v1.2: custom categories
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from schema.sql. Safe to run more than once.
-- =============================================================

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
