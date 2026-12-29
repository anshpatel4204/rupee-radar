-- =============================================================
-- Rupee Radar v4.4: keep the free project awake
-- Run once on an existing project (SQL Editor → New query → Run). New
-- projects get it from schema.sql. Safe to run more than once.
--
-- Supabase pauses a free project after about a week with no activity. A
-- scheduled GitHub Action (.github/workflows/keep-alive.yml) calls this
-- once a day with the public key. It reads nothing and changes nothing.
-- =============================================================

create or replace function public.keep_alive()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$ select true $$;

revoke all on function public.keep_alive() from public;
grant execute on function public.keep_alive() to anon, authenticated;
