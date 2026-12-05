-- =============================================================
-- Rupee Radar — default categories
-- Run after schema.sql. Safe to run more than once.
-- user_id is null → visible to every user, editable by no one
-- through the API.
-- =============================================================

insert into public.categories (user_id, name, type, color) values
  -- Money out
  (null, 'Food',           'expense', '#D9822B'),
  (null, 'Transport',      'expense', '#3E7CB1'),
  (null, 'Rent',           'expense', '#6B5CA5'),
  (null, 'Bills',          'expense', '#8C6D1F'),
  (null, 'Shopping',       'expense', '#C2477A'),
  (null, 'Health',         'expense', '#2E8B7A'),
  (null, 'Education',      'expense', '#4F5BD5'),
  (null, 'Entertainment',  'expense', '#A64AC9'),
  (null, 'Subscriptions',  'expense', '#5F7A8A'),
  (null, 'Other',          'expense', '#7A7486'),
  -- Money in
  (null, 'Salary',         'income',  '#1F7A5C'),
  (null, 'Freelance',      'income',  '#2F9E8F'),
  (null, 'Gift',           'income',  '#C9A227'),
  (null, 'Refund',         'income',  '#4C8C2B'),
  (null, 'Interest',       'income',  '#3B6E8F'),
  (null, 'Other',          'income',  '#7A7486')
on conflict (user_id, name, type) do nothing;
