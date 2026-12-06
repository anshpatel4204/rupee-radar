-- =============================================================
-- Rupee Radar v1.5: more built-in money-out categories
-- Run once on an existing project (SQL Editor → New query → Run).
-- New projects get this from seed.sql. Safe to run more than once.
--
-- Adds 12 built-in money-out categories and gives Subscriptions its
-- own colour (it was almost the same grey as Other).
--
-- If a user already made their own category with the same name and
-- type as a built-in (any letter case), its transactions move to the
-- built-in one and their copy is removed, so the name isn't listed
-- twice. Nothing else about their transactions changes.
-- =============================================================

begin;

-- 1. The new built-in categories.
insert into public.categories (user_id, name, type, color) values
  (null, 'Groceries',             'expense', '#519C03'),
  (null, 'Fuel & vehicle',        'expense', '#6D4B04'),
  (null, 'Travel',                'expense', '#1D84F5'),
  (null, 'Household',             'expense', '#B67169'),
  (null, 'Personal care',         'expense', '#B077B5'),
  (null, 'Insurance',             'expense', '#065A7C'),
  (null, 'Family & pets',         'expense', '#6529A9'),
  (null, 'Gifts & donations',     'expense', '#CA4406'),
  (null, 'Loans & EMI',           'expense', '#971E03'),
  (null, 'Taxes & fees',          'expense', '#844761'),
  (null, 'Savings & investments', 'expense', '#176407'),
  (null, 'Cash withdrawal',       'expense', '#8C0779')
on conflict (user_id, name, type) do nothing;

-- 2. Users' own categories that now have the same name as a built-in.
create temporary table v15_clashes on commit drop as
select own.id as own_id, builtin.id as builtin_id
from public.categories own
join public.categories builtin
  on builtin.user_id is null
 and builtin.type = own.type
 and lower(builtin.name) = lower(own.name)
where own.user_id is not null;

update public.transactions t
   set category_id = c.builtin_id
  from v15_clashes c
 where t.category_id = c.own_id;

delete from public.categories
 where id in (select own_id from v15_clashes);

-- 3. Subscriptions: new colour, only if it still has the old one.
update public.categories
   set color = '#8778FC'
 where user_id is null
   and type = 'expense'
   and name = 'Subscriptions'
   and color = '#5F7A8A';

commit;

-- Check: should list 22 built-in money-out categories.
select name, color
from public.categories
where user_id is null and type = 'expense'
order by name;
