-- Pre-signup hardening (ZEN-37), from the security review before signups
-- open. Two holes a signed-in stranger could reach by calling PostgREST
-- directly with their own JWT, skipping the app:
--
-- 1. avatar_url. 20261120000000 granted UPDATE(avatar_url) to authenticated,
--    and the table checks only that the value is https. The rule that a photo
--    must be the user's own upload (in their folder of the avatars bucket)
--    lived only in /api/profile, so a direct PATCH could set any URL. Since
--    authors show on Discover and meditation pages, that URL would load for
--    every visitor: a tracking pixel, or any image at all. The column is now
--    written only by /api/profile, with the service role, after its check.
--    Values already stored stay, as the route has always let them.
--
-- 2. popular_meditations counted every meditation_plays row, and a signed-in
--    user may insert as many of their own rows as they like (insert_own), so
--    one account could push any meditation to the top of Popular. It now
--    counts listeners: each account's plays of a meditation count once, as
--    its favorites always did (one row per user by the primary key).
--
-- Additive only: a revoke, and the function recreated with the same
-- signature, so its grants (anon and authenticated, from 20261022000036)
-- carry over.

revoke update (avatar_url) on public.user_profiles from authenticated;

comment on column public.user_profiles.avatar_url is
  'Public URL of the owner''s own upload in the avatars bucket. Written only by /api/profile with the service role, after it checks the URL is in the owner''s folder.';

create or replace function public.popular_meditations(row_limit int default 12)
returns table (meditation_id uuid, favorites bigint, plays bigint, score bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, f.n, p.n, f.n + p.n
  from public.meditations m
  cross join lateral (
    select count(*) as n from public.favorites x
    where x.meditation_id = m.id and x.user_id <> m.user_id
  ) f
  cross join lateral (
    select count(distinct x.user_id) as n from public.meditation_plays x
    where x.meditation_id = m.id and x.user_id <> m.user_id
  ) p
  where m.is_public
    and m.status = 'completed'
    and f.n + p.n > 0
  order by f.n + p.n desc, m.created_at desc
  limit greatest(1, least(coalesce(row_limit, 12), 50));
$$;

comment on function public.popular_meditations is
  'Favorites plus listeners (each signed-in account''s plays count once) per public, completed meditation, owner excluded. Security definer: returns counts only.';
