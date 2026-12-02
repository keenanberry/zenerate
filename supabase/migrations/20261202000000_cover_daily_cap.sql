-- A per-user daily cap on generated covers (card ZEN-25).
--
-- reserve_cover_generation capped covers at 3 per meditation, but nothing
-- capped a user: many short drafts could spend the Gateway credits that pay
-- for everyone's covers. The cap is now also a rolling 24 hours per owner.
--
-- meditations.cover_generations is a per-meditation counter with no time in
-- it, so the daily count needs its own ledger: cover_generation_events, one
-- row per reserved cover, written by the reserve and deleted by the release
-- when the generation fails. Shaped like chat_turns: no policies, nothing
-- for anon or authenticated, the service role and the security definer
-- functions alone. Its meditation_id is `on delete set null`, never cascade,
-- so deleting a meditation refunds nothing (the audio ledger's rule,
-- 20261120010000). Its user_id cascades with the account, as chat_turns does.
--
-- reserve_cover_generation gains p_daily_cap, with a default of 10, in one
-- transaction: the old one-argument function is dropped and the two-argument
-- one created, so there is never a moment with no function, and the code
-- still on main (which passes p_meditation alone) gets the default cap the
-- moment this applies. The app passes PER_USER_DAILY_COVER_LIMIT, or no cap
-- for a QUOTA_EXEMPT_USER_IDS account. Refusals: null at the meditation's 3,
-- as before; the exception 'daily_cover_cap_reached' at the owner's daily cap.
--
-- Deploys to production on merge. Additive for the data: a new table, the
-- reserve recreated with a defaulted argument, the release replaced with the
-- same signature. Execute stays with service_role alone.

create table public.cover_generation_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  meditation_id uuid references public.meditations(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.cover_generation_events is
  'One row per reserved cover, written by reserve_cover_generation and removed by release_cover_generation on failure. The per-user daily cover cap counts it.';
comment on column public.cover_generation_events.meditation_id is
  'The meditation the cover was for; null once it is deleted. The row stays: the daily cap counts it.';

alter table public.cover_generation_events enable row level security;
-- No policies: nothing but the service role (which bypasses RLS) and the
-- security definer functions below touches it.

create index idx_cover_generation_events_user_created
  on public.cover_generation_events(user_id, created_at);
create index idx_cover_generation_events_meditation_created
  on public.cover_generation_events(meditation_id, created_at);

revoke all on public.cover_generation_events from public, anon, authenticated;
grant select, insert, delete on public.cover_generation_events to service_role;

drop function public.reserve_cover_generation(uuid);

-- The meditation's new count (1 to 3), or null when it is at its cap or does
-- not exist. Raises 'daily_cover_cap_reached' when the owner has reserved
-- p_daily_cap covers in the last 24 hours. A per-owner advisory lock makes
-- the daily count race-safe; the conditional UPDATE's row lock still holds
-- the per-meditation cap, as before.
create function public.reserve_cover_generation(
  p_meditation uuid,
  p_daily_cap integer default 10
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_generations integer;
  v_count integer;
begin
  select user_id, cover_generations into v_user_id, v_generations
    from public.meditations where id = p_meditation;
  -- The meditation's own cap answers first, so a meditation at 3 is told
  -- that rather than the daily cap. The UPDATE below re-checks it.
  if v_user_id is null or v_generations >= 3 then
    return null;
  end if;

  perform pg_advisory_xact_lock(hashtext('cover_generations:' || v_user_id::text));

  if (select count(*) from public.cover_generation_events
      where user_id = v_user_id
        and created_at > now() - interval '24 hours') >= p_daily_cap then
    raise exception 'daily_cover_cap_reached' using errcode = 'P0004';
  end if;

  update public.meditations
     set cover_generations = cover_generations + 1
   where id = p_meditation
     and cover_generations < 3
  returning cover_generations into v_count;

  if v_count is null then
    return null;
  end if;

  insert into public.cover_generation_events (user_id, meditation_id)
  values (v_user_id, p_meditation);
  return v_count;
end;
$$;

-- Give back a reserved generation after a failure: the meditation's count,
-- never below 0, and the newest ledger row for it, so the daily cap gets the
-- slot back too.
create or replace function public.release_cover_generation(p_meditation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.meditations
     set cover_generations = greatest(cover_generations - 1, 0)
   where id = p_meditation;

  delete from public.cover_generation_events
   where id = (
     select id from public.cover_generation_events
      where meditation_id = p_meditation
      order by created_at desc
      limit 1
   );
end;
$$;

revoke all on function public.reserve_cover_generation(uuid, integer) from public, anon, authenticated;
revoke all on function public.release_cover_generation(uuid) from public, anon, authenticated;
grant execute on function public.reserve_cover_generation(uuid, integer) to service_role;
grant execute on function public.release_cover_generation(uuid) to service_role;
