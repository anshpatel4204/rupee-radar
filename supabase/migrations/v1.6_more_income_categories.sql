-- =============================================================
-- Rupee Radar v1.6: more built-in money-in categories
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from seed.sql. Safe to run more than once.
--
-- Adds 9 built-in money-in categories, each with its own colour.
--
-- If a user already made their own category with the same name and
-- type as a built-in (any letter case), its transactions move to the
-- built-in one and their copy is removed, so the name isn't listed
-- twice. Nothing else about their transactions changes.
-- =============================================================

begin;

-- 1. The new built-in categories.
insert into public.categories (user_id, name, type, color) values
  (null, 'Bonus & commission',      'income', '#EC525A'),
  (null, 'Investment returns',      'income', '#1844B9'),
  (null, 'Rental income',           'income', '#A55702'),
  (null, 'Pension',                 'income', '#55570E'),
  (null, 'Scholarships & grants',   'income', '#5976F3'),
  (null, 'Pocket money',            'income', '#BE62D9'),
  (null, 'Alimony & child support', 'income', '#B8338A'),
  (null, 'Loan received',           'income', '#A10033'),
  (null, 'Transfer in',             'income', '#7D2BA5')
on conflict (user_id, name, type) do nothing;

-- 2. Users' own categories that now have the same name as a built-in.
create temporary table v16_clashes on commit drop as
select own.id as own_id, builtin.id as builtin_id
from public.categories own
join public.categories builtin
  on builtin.user_id is null
 and builtin.type = own.type
 and lower(builtin.name) = lower(own.name)
where own.user_id is not null;

update public.transactions t
   set category_id = c.builtin_id
  from v16_clashes c
 where t.category_id = c.own_id;

delete from public.categories
 where id in (select own_id from v16_clashes);

commit;

-- Check: should list 15 built-in money-in categories.
select name, color
from public.categories
where user_id is null and type = 'income'
order by name;
