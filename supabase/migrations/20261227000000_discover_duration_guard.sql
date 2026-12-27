-- Discover's duration filter: one row must not break it for everyone (ZEN-49).
--
-- settings is the owner's to write (20261030000058's column grants), and
-- discover_meditations cast any all-digit duration to int. A public meditation
-- with {"duration": 99999999999} therefore raised "out of range for type
-- integer" on every Discover read that filters by length.
--
-- Two guards. The function casts only what fits, whatever a row holds, so
-- rows from before this migration are safe too. The check refuses new junk.
--
-- Deploys to production on merge. No signature or grant changes: create or
-- replace keeps the function's grants.

-- ── discover_meditations: cast only what fits ───────────────────────────────
--
-- Same body as 20261121010000 but for the {1,4}: up to 9999 minutes. A longer
-- number has no usable length, so length filters leave that row out.

create or replace function public.discover_meditations(
  q text default null,
  any_tags text[] default null,
  tag text default null,
  meditation_type text default null,
  min_minutes int default null,
  max_minutes int default null,
  row_limit int default 50
)
returns table (
  id uuid,
  title text,
  description text,
  tags text[],
  script text,
  status text,
  is_public boolean,
  is_featured boolean,
  settings jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  cover_path text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.title, m.description, m.tags, m.script, m.status, m.is_public,
         m.is_featured, m.settings, m.created_at, m.updated_at, m.cover_path
  from public.meditations m
  cross join (
    select case when nullif(btrim(q), '') is not null
      then websearch_to_tsquery('english', q)
    end as query
  ) p
  cross join lateral (
    select case when m.settings->>'duration' ~ '^[0-9]{1,4}$'
      then (m.settings->>'duration')::int
    end as minutes
  ) d
  where m.is_public
    and m.status = 'completed'
    and (p.query is null or m.search @@ p.query)
    and (any_tags is null or cardinality(any_tags) = 0 or m.tags && any_tags)
    and (tag is null or m.tags @> array[tag])
    and (meditation_type is null or m.settings->>'type' = meditation_type)
    and (min_minutes is null or d.minutes >= min_minutes)
    and (max_minutes is null or d.minutes <= max_minutes)
  order by
    case when p.query is not null then ts_rank(m.search, p.query) end desc nulls last,
    m.created_at desc
  limit greatest(1, least(coalesce(row_limit, 50), 100));
$$;

-- ── meditations: a duration is a sane number of minutes, or absent ──────────
--
-- The studio writes whole minutes from 1 to 90. The check is looser on
-- purpose (a fraction or a numeric string passes): it is there to stop junk,
-- and an owner's old row must stay editable. `not valid` skips checking the
-- rows already there, so an odd one cannot fail the deploy.

alter table public.meditations
  add constraint meditations_duration_sane
  check (
    settings->>'duration' is null
    or settings->>'duration' ~ '^[0-9]{1,4}(\.[0-9]{1,6})?$'
  ) not valid;
