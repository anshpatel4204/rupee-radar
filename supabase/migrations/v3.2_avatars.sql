-- =============================================================
-- Rupee Radar v3.2: profile photos
-- Run once on an existing project, after the v2.2 migration
-- (SQL Editor → New query → Run). New projects get all of this from
-- schema.sql. Safe to run more than once. Run it before v3.2 is merged
-- to main: the app reads profiles.avatar_path from v3.2 on.
--
-- What it does
-- 1. profiles.avatar_path: where the photo is, always inside the
--    person's own folder (<user id>/<name>.webp or .jpg).
-- 2. A private "avatars" bucket: 512 KB at most, WebP or JPEG only. The
--    app shrinks every photo to 256 × 256 before it uploads, which also
--    drops its EXIF data (camera, place).
-- 3. Each signed-in person can read, add, replace and delete only the
--    files in their own folder. Nobody else, signed in or not, can.
--    Photos are shown through short-lived signed links, never public ones.
-- =============================================================

begin;

-- -------------------------------------------------------------
-- 1. Where the photo is
-- -------------------------------------------------------------
alter table public.profiles add column if not exists avatar_path text;

alter table public.profiles drop constraint if exists profiles_avatar_path_check;
alter table public.profiles add constraint profiles_avatar_path_check
  check (avatar_path is null or avatar_path ~ ('^' || user_id::text || '/[A-Za-z0-9-]{1,64}\.(webp|jpg)$'));

-- -------------------------------------------------------------
-- 2. The bucket
-- -------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- -------------------------------------------------------------
-- 3. Only your own folder: avatars/<your user id>/...
-- -------------------------------------------------------------
drop policy if exists "avatars: read own" on storage.objects;
create policy "avatars: read own"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars: add own" on storage.objects;
create policy "avatars: add own"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars: replace own" on storage.objects;
create policy "avatars: replace own"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "avatars: delete own" on storage.objects;
create policy "avatars: delete own"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
