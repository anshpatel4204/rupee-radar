-- =============================================================
-- Rupee Radar v4.3: credit card bills
-- Run once on an existing project, after the v4.1 migration
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once.
--
-- What it does
-- A credit card account can now say when its statement is made and
-- when the bill is due (both a day of the month, read off the bill), how
-- the bank works out the minimum due, and its interest a month. The app
-- works out each bill from the card's entries. All four are optional;
-- the two days go together. No card numbers are stored.
-- =============================================================

begin;

alter table public.accounts
  add column if not exists statement_day smallint,
  add column if not exists due_day smallint,
  add column if not exists min_due_percent numeric(5,2),
  add column if not exists interest_percent numeric(5,2);

alter table public.accounts drop constraint if exists accounts_card_days;
alter table public.accounts add constraint accounts_card_days check (
  (statement_day is null and due_day is null)
  or (type = 'credit_card'
      and statement_day is not null and due_day is not null
      and statement_day between 1 and 31
      and due_day between 1 and 31)
);

alter table public.accounts drop constraint if exists accounts_card_rates;
alter table public.accounts add constraint accounts_card_rates check (
  (min_due_percent is null or (type = 'credit_card' and min_due_percent > 0 and min_due_percent <= 100))
  and (interest_percent is null or (type = 'credit_card' and interest_percent >= 0 and interest_percent <= 10))
);

commit;
