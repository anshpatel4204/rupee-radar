-- =============================================================
-- Rupee Radar — default categories
-- Run after schema.sql. Safe to run more than once.
-- user_id is null → visible to every user, editable by no one
-- through the API.
--
-- Money moved between your own accounts (cash withdrawals, transfers in)
-- is a transfer, not a category, since v2.1.
--
-- Colours: no two colours of the same type are alike (OKLab ΔE ≥ 8.5).
-- Colours added in v1.5 and v1.6 also have at least 3:1 contrast on white
-- and on the page background (#F1F0F6). Names are always shown
-- next to the colour, so it is never the only cue.
-- =============================================================

insert into public.categories (user_id, name, type, color) values
  -- Money out
  (null, 'Food',                  'expense', '#D9822B'),
  (null, 'Groceries',             'expense', '#519C03'),
  (null, 'Transport',             'expense', '#3E7CB1'),
  (null, 'Fuel & vehicle',        'expense', '#6D4B04'),
  (null, 'Travel',                'expense', '#1D84F5'),
  (null, 'Rent',                  'expense', '#6B5CA5'),
  (null, 'Household',             'expense', '#B67169'),
  (null, 'Bills',                 'expense', '#8C6D1F'),
  (null, 'Subscriptions',         'expense', '#8778FC'),
  (null, 'Shopping',              'expense', '#C2477A'),
  (null, 'Personal care',         'expense', '#B077B5'),
  (null, 'Health',                'expense', '#2E8B7A'),
  (null, 'Insurance',             'expense', '#065A7C'),
  (null, 'Education',             'expense', '#4F5BD5'),
  (null, 'Entertainment',         'expense', '#A64AC9'),
  (null, 'Family & pets',         'expense', '#6529A9'),
  (null, 'Gifts & donations',     'expense', '#CA4406'),
  (null, 'Loans & EMI',           'expense', '#971E03'),
  (null, 'Taxes & fees',          'expense', '#844761'),
  (null, 'Savings & investments', 'expense', '#176407'),
  (null, 'Other',                 'expense', '#7A7486'),
  -- Money in
  (null, 'Salary',                  'income', '#1F7A5C'),
  (null, 'Bonus & commission',      'income', '#EC525A'),
  (null, 'Freelance',               'income', '#2F9E8F'),
  (null, 'Interest',                'income', '#3B6E8F'),
  (null, 'Investment returns',      'income', '#1844B9'),
  (null, 'Rental income',           'income', '#A55702'),
  (null, 'Pension',                 'income', '#55570E'),
  (null, 'Scholarships & grants',   'income', '#5976F3'),
  (null, 'Pocket money',            'income', '#BE62D9'),
  (null, 'Alimony & child support', 'income', '#B8338A'),
  (null, 'Gift',                    'income', '#C9A227'),
  (null, 'Refund',                  'income', '#4C8C2B'),
  (null, 'Loan received',           'income', '#A10033'),
  (null, 'Other',                   'income', '#7A7486')
on conflict (user_id, name, type) do nothing;
