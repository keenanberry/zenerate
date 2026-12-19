-- Daily caps on voice input in the studio (ZEN-45).
--
-- The studio's microphone records a short clip and /api/transcribe sends it
-- through Vercel's AI Gateway to a transcription model, billed per minute of
-- audio. Shaped like chat_turns: one row per transcription, reserved before
-- the model runs, counted per user and across every account over a rolling
-- 24 hours. A failed transcription gives its row back. Keyed by user, so
-- nothing the owner can delete refunds a slot; it cascades with the account.
--
-- Deploys to production on merge. Additive: a new table and two functions,
-- execute for service_role alone.

create table public.transcriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  created_at timestamptz not null default now()
);

comment on table public.transcriptions is
  'One row per studio voice-input transcription, written by reserve_transcription and removed by release_transcription on failure. The per-user and global daily caps count it.';

alter table public.transcriptions enable row level security;
-- No policies: nothing but the service role (which bypasses RLS) and the
-- security definer functions below touches it.

create index idx_transcriptions_user_created on public.transcriptions(user_id, created_at);
create index idx_transcriptions_created on public.transcriptions(created_at);

revoke all on public.transcriptions from public, anon, authenticated;
grant select, insert, delete on public.transcriptions to service_role;

-- Atomic check-and-reserve, as reserve_chat_turn: a global advisory lock so
-- the global count is race-safe across users, a per-user one for the user's
-- count. Returns the row's id, or raises 'global_cap_reached' or
-- 'quota_exceeded'.
create function public.reserve_transcription(
  p_user_id uuid,
  p_per_user_cap integer,
  p_global_cap integer
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_since timestamptz := now() - interval '24 hours';
begin
  perform pg_advisory_xact_lock(hashtext('transcriptions_global'));
  perform pg_advisory_xact_lock(hashtext('transcriptions:' || p_user_id::text));

  if (select count(*) from public.transcriptions where created_at > v_since) >= p_global_cap then
    raise exception 'global_cap_reached' using errcode = 'P0002';
  end if;

  if (select count(*) from public.transcriptions
      where user_id = p_user_id and created_at > v_since) >= p_per_user_cap then
    raise exception 'quota_exceeded' using errcode = 'P0003';
  end if;

  insert into public.transcriptions (user_id) values (p_user_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Give back a reserved transcription after the model failed.
create function public.release_transcription(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.transcriptions where id = p_id;
$$;

revoke all on function public.reserve_transcription(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.release_transcription(uuid) from public, anon, authenticated;
grant execute on function public.reserve_transcription(uuid, integer, integer) to service_role;
grant execute on function public.release_transcription(uuid) to service_role;
