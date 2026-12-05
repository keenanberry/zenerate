-- Profile photos go through the server (tasks/post-ship/image-moderation.md).
--
-- Until now the browser uploaded a photo straight to the avatars bucket with
-- the person's own session, under the owner-folder policies of
-- 20261121000000, and nothing checked what the photo showed. Now the browser
-- sends the processed photo to POST /api/profile/avatar, which checks it with
-- an automatic moderation model and only then writes it with the service role
-- (which bypasses RLS) into the caller's folder, sets avatar_url, and deletes
-- the photo it replaced. DELETE /api/profile/avatar clears and deletes it.
--
-- 1. The four owner-folder policies are dropped, so a signed-in user's own
--    JWT can no longer insert, update, delete or list anything in the bucket.
--    An upload that skipped the server would skip the check. Select goes
--    too: Storage needed it only to read a row back on the client's delete
--    and upsert, which no longer happen. Showing a photo needs no policy: the
--    bucket is public, and public URLs bypass RLS. The bucket's own limits
--    (1 MB, image/webp and image/jpeg) still apply to every write.
--
-- 2. avatar_upload_events: one row per upload that reached the check,
--    whatever its outcome (allowed, rejected, or the check failing), written
--    by reserve_avatar_upload, so the route can cap uploads per user per
--    rolling 24 hours. Shaped like chat_turns: no policies, nothing for anon
--    or authenticated, the service role and the security definer function
--    alone. Rows cascade with the account. Nothing gives a slot back: a
--    refusal costs a slot too, so the check cannot be probed without limit.
--
-- Deploys to production on merge, with the app code that uses it (the same
-- PR). Drops only policies; the data is untouched.

drop policy if exists "avatars: owner reads own folder" on storage.objects;
drop policy if exists "avatars: owner uploads to own folder" on storage.objects;
drop policy if exists "avatars: owner updates own folder" on storage.objects;
drop policy if exists "avatars: owner deletes own folder" on storage.objects;

create table public.avatar_upload_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  created_at timestamptz not null default now()
);

comment on table public.avatar_upload_events is
  'One row per profile photo upload that reached the moderation check, written only by reserve_avatar_upload. The per-user daily upload cap counts it.';

alter table public.avatar_upload_events enable row level security;
-- No policies: nothing but the service role (which bypasses RLS) and the
-- security definer function below touches it.

create index idx_avatar_upload_events_user_created
  on public.avatar_upload_events(user_id, created_at);

revoke all on public.avatar_upload_events from public, anon, authenticated;
grant select, insert, delete on public.avatar_upload_events to service_role;

-- Atomic check-and-reserve, as reserve_chat_turn: a per-user advisory lock
-- so concurrent uploads cannot all pass one count. Returns the event id or
-- raises 'avatar_upload_cap_reached'.
create function public.reserve_avatar_upload(
  p_user_id uuid,
  p_daily_cap integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('avatar_uploads:' || p_user_id::text));

  if (select count(*) from public.avatar_upload_events
      where user_id = p_user_id
        and created_at > now() - interval '24 hours') >= p_daily_cap then
    raise exception 'avatar_upload_cap_reached' using errcode = 'P0006';
  end if;

  insert into public.avatar_upload_events (user_id) values (p_user_id)
  returning id into v_event_id;
  return v_event_id;
end;
$$;

revoke all on function public.reserve_avatar_upload(uuid, integer)
  from public, anon, authenticated;
grant execute on function public.reserve_avatar_upload(uuid, integer)
  to service_role;

comment on column public.user_profiles.avatar_url is
  'Public URL of the owner''s photo in the avatars bucket. Written only by /api/profile/avatar with the service role, after the photo passes the moderation check.';
