-- =============================================================
-- Rupee Radar v1.4: search across all months
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from schema.sql. Safe to run more than once.
-- =============================================================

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
