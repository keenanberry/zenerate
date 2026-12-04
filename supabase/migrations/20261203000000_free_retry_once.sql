-- One free retry per original failure, and a refunded one doesn't use it.
--
-- reserve_audio_generation granted a free retry of any failed event that had
-- no retry yet, free retries included. A failed free retry therefore earned
-- another free retry, forever, outside the monthly cap. The p_retry_of event
-- must now be a paid render (is_free_retry = false); a retry of a free retry
-- raises 'free_retry_used', so the caller can offer a paid render instead.
--
-- The other way round: a free retry whose start was refunded (the generate
-- route refunds the slot when the workflow will not start, or when another
-- request flipped the status first) never ran, yet its row still counted as
-- "already retried", so the owner lost the free retry for nothing. A
-- 'refunded' retry row no longer counts; one that ran and failed still does.
--
-- Same signature, security and grants as 20261030000058_launch_security.sql;
-- only the two retry checks change. Backward compatible: callers that never
-- retry a free retry or retry after a refund see no difference.

create or replace function public.reserve_audio_generation(
  p_user_id uuid,
  p_meditation_id uuid,
  p_per_user_cap integer,
  p_global_cap integer,
  p_retry_of uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_event_id uuid;
  v_user_count integer;
  v_global_count integer;
  v_parent record;
  v_existing_retry uuid;
  v_year_month text := to_char(now(), 'YYYY-MM');
begin
  perform pg_advisory_xact_lock(hashtext('audio_generation_global'));
  perform pg_advisory_xact_lock(hashtext(p_user_id::text));

  if p_retry_of is not null then
    select user_id, meditation_id, status, is_free_retry into v_parent
      from public.audio_generation_events
      where id = p_retry_of;

    if not found
       or v_parent.user_id <> p_user_id
       or v_parent.meditation_id <> p_meditation_id
       or v_parent.status <> 'failed' then
      raise exception 'invalid_retry'
        using errcode = 'P0001';
    end if;

    -- Only a paid render earns a free retry; a failed free retry does not.
    if v_parent.is_free_retry then
      raise exception 'free_retry_used'
        using errcode = 'P0005';
    end if;

    -- A refunded retry never ran, so it doesn't spend the free retry.
    select id into v_existing_retry
      from public.audio_generation_events
      where retry_of = p_retry_of
        and status <> 'refunded'
      limit 1;

    if v_existing_retry is not null then
      raise exception 'invalid_retry'
        using errcode = 'P0001';
    end if;

    insert into public.audio_generation_events
      (user_id, meditation_id, status, is_free_retry, retry_of)
    values
      (p_user_id, p_meditation_id, 'pending', true, p_retry_of)
    returning id into v_event_id;

    return v_event_id;
  end if;

  -- Everything but a refund counts, failed renders included.
  select count(*) into v_global_count
    from public.audio_generation_events
    where year_month = v_year_month
      and is_free_retry = false
      and status <> 'refunded';

  if v_global_count >= p_global_cap then
    raise exception 'global_cap_reached'
      using errcode = 'P0002';
  end if;

  select count(*) into v_user_count
    from public.audio_generation_events
    where user_id = p_user_id
      and year_month = v_year_month
      and is_free_retry = false
      and status <> 'refunded';

  if v_user_count >= p_per_user_cap then
    raise exception 'quota_exceeded'
      using errcode = 'P0003';
  end if;

  insert into public.audio_generation_events
    (user_id, meditation_id, status, is_free_retry)
  values
    (p_user_id, p_meditation_id, 'pending', false)
  returning id into v_event_id;

  return v_event_id;
end;
$$;

-- create or replace keeps the existing grants; restated so this file says
-- who may call it.
revoke all on function public.reserve_audio_generation(uuid, uuid, integer, integer, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_audio_generation(uuid, uuid, integer, integer, uuid)
  to service_role;
