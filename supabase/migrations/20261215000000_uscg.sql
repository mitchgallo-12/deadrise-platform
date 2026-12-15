-- USCG vessel documentation records.
--
-- Public Coast Guard data, pulled from PSIX (the weekly public snapshot of
-- MISLE vessel data) and the Merchant Vessels of the United States (MVUS)
-- documented-vessel file, kept beside the hulls that members register.
--
-- Every value is stored as an observation: which field, what it said, which
-- source said it, and when it was first and last seen. A change between two
-- imports (a new name, a new hailing port, a new managing owner) is a new
-- observation, so the history builds up from the day a vessel is first
-- imported. The Coast Guard files are snapshots; they do not carry history.
--
-- Everything here is editors only. Owners and captains see the non-sensitive
-- current values for their own hull through hull_uscg_record().


-- ---------------------------------------------------------------------------
-- Matching keys on hulls
-- ---------------------------------------------------------------------------

-- HINs are written with and without dashes and spaces. Compare them bare.
create or replace function public.normalize_hin(p text)
returns text language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- Official numbers are digits, sometimes written with a leading "ON" or "D".
create or replace function public.normalize_official_number(p text)
returns text language sql immutable as $$
  select nullif(ltrim(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g'), '0'), '')
$$;

alter table public.hulls add column official_number text;  -- USCG documentation number, when documented
create unique index hulls_official_number_key on public.hulls (public.normalize_official_number(official_number));
create index hulls_hin_norm_idx on public.hulls (public.normalize_hin(hin));


-- ---------------------------------------------------------------------------
-- Vessels, import runs and observations
-- ---------------------------------------------------------------------------

create type public.uscg_source as enum ('psix', 'mvus');

create table public.uscg_import_runs (
  id uuid primary key default gen_random_uuid(),
  source public.uscg_source not null,
  triggered_by text not null check (triggered_by in ('editor', 'schedule', 'script')),
  description text,                      -- "PSIX lookup HIN XYZ...", "MVUS May 2026, NC and SC, 30-100 ft"
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  vessels_seen int not null default 0,
  values_changed int not null default 0,
  hulls_linked int not null default 0,
  error text,
  created_by uuid default auth.uid() references auth.users (id)
);

create type public.uscg_match as enum ('hin', 'official_number', 'editor');

create table public.uscg_vessels (
  id uuid primary key default gen_random_uuid(),
  official_number text unique,           -- normalized, see normalize_official_number()
  psix_vessel_id int unique,             -- PSIX's own key, needed for its detail calls
  hin text,                              -- normalized, see normalize_hin()
  hull_id uuid references public.hulls (id) on delete set null,
  match public.uscg_match,
  watch boolean not null default true,   -- include in the scheduled refresh
  first_seen_at timestamptz not null default now(),
  last_fetched_at timestamptz,
  check (official_number is not null or psix_vessel_id is not null or hin is not null),
  check ((hull_id is null) = (match is null))
);

create index uscg_vessels_hin_idx on public.uscg_vessels (hin);
create index uscg_vessels_hull_idx on public.uscg_vessels (hull_id);

-- Fields we keep. Anything else in a Coast Guard file is dropped before it
-- reaches the database, including every address and person-name column.
create or replace function public.uscg_fields()
returns text[] language sql immutable as $$
  select array[
    'vessel_name', 'official_number', 'hin', 'call_sign', 'flag',
    'builder', 'place_built', 'year_built', 'hull_material',
    'length_ft', 'breadth_ft', 'depth_ft', 'gross_tons', 'net_tons',
    'hailing_port', 'service_type', 'service_subtype', 'status',
    'document',                          -- one value per certificate: type, number, issued, expires
    'managing_owner'                     -- the business named on the documentation (sensitive)
  ]
$$;

-- Fields that may hold more than one value at once.
create or replace function public.uscg_multi_fields()
returns text[] language sql immutable as $$ select array['document'] $$;

create table public.uscg_observations (
  id bigint generated always as identity primary key,
  vessel_id uuid not null references public.uscg_vessels (id) on delete cascade,
  field text not null check (field = any (public.uscg_fields())),
  value text not null check (length(value) between 1 and 500),
  source public.uscg_source not null,
  source_ref text not null,              -- "PSIX getVesselDimensions VesselID 123456", "MVUS release 2026-05"
  first_seen_at timestamptz not null,    -- when the source first gave this value
  last_seen_at timestamptz not null,     -- when the source last confirmed it
  run_id uuid references public.uscg_import_runs (id) on delete set null,
  -- Fields that can name or point to a person. Never shown outside the editor desk.
  sensitive boolean generated always as (field = 'managing_owner') stored
);

create index uscg_observations_vessel_idx on public.uscg_observations (vessel_id, field, last_seen_at desc);

-- The latest value of each field, with where it came from.
create view public.uscg_current with (security_invoker = true) as
  select distinct on (o.vessel_id, o.field, case when o.field = any (public.uscg_multi_fields()) then o.value end)
         o.vessel_id, o.field, o.value, o.source, o.source_ref, o.first_seen_at, o.last_seen_at, o.sensitive
    from public.uscg_observations o
   order by o.vessel_id, o.field, case when o.field = any (public.uscg_multi_fields()) then o.value end,
            o.last_seen_at desc, o.id desc;

-- Every value that replaced an earlier one: renames, new hailing ports, new
-- managing owners. This is the chain of title as far as the public data shows it.
create view public.uscg_changes with (security_invoker = true) as
  select o.vessel_id, o.field, p.value as old_value, o.value as new_value,
         p.last_seen_at as old_last_seen_at, o.first_seen_at as changed_by, o.source, o.source_ref, o.sensitive
    from public.uscg_observations o
    join lateral (
      select p.value, p.last_seen_at
        from public.uscg_observations p
       where p.vessel_id = o.vessel_id and p.field = o.field and p.id < o.id
       order by p.id desc
       limit 1
    ) p on p.value <> o.value
   where not (o.field = any (public.uscg_multi_fields()));


-- ---------------------------------------------------------------------------
-- Ingest one vessel
-- ---------------------------------------------------------------------------

-- p_vessel: {"official_number": "...", "psix_vessel_id": 123, "hin": "...",
--            "values": {"vessel_name": "...", "length_ft": "61.2", "document": ["...", "..."], ...}}
--
-- Runs as the caller, so row-level security applies: editors, and the
-- service role used by the scheduled import, may call it.
create or replace function public.uscg_ingest(
  p_run uuid,
  p_source public.uscg_source,
  p_source_ref text,
  p_fetched_at timestamptz,
  p_vessel jsonb
) returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_on text := public.normalize_official_number(p_vessel ->> 'official_number');
  v_psix int := nullif(p_vessel ->> 'psix_vessel_id', '')::int;
  v_hin text := public.normalize_hin(p_vessel ->> 'hin');
  v_id uuid;
  v_hull uuid;
  v_match public.uscg_match;
  v_changed int := 0;
  v_linked int := 0;
  v_field text;
  v_values jsonb;
  v_value text;
  v_latest record;
begin
  if v_on is null and v_psix is null and v_hin is null then
    raise exception 'A vessel needs an official number, a PSIX id or a HIN.';
  end if;

  -- Find the vessel by its strongest key.
  select id into v_id from public.uscg_vessels where v_psix is not null and psix_vessel_id = v_psix;
  if v_id is null then
    select id into v_id from public.uscg_vessels where v_on is not null and official_number = v_on;
  end if;
  if v_id is null and v_on is null and v_psix is null then
    select id into v_id from public.uscg_vessels where hin = v_hin and official_number is null and psix_vessel_id is null;
  end if;

  if v_id is null then
    insert into public.uscg_vessels (official_number, psix_vessel_id, hin, first_seen_at, last_fetched_at)
    values (v_on, v_psix, v_hin, p_fetched_at, p_fetched_at)
    returning id into v_id;
  else
    update public.uscg_vessels
       set official_number = coalesce(official_number, v_on),
           psix_vessel_id = coalesce(psix_vessel_id, v_psix),
           hin = coalesce(v_hin, hin),
           last_fetched_at = greatest(coalesce(last_fetched_at, p_fetched_at), p_fetched_at)
     where id = v_id;
  end if;

  -- Record each value. Same as the latest: confirm it. Different: a new observation.
  for v_field, v_values in
    select key, case jsonb_typeof(value) when 'array' then value else jsonb_build_array(value) end
      from jsonb_each(coalesce(p_vessel -> 'values', '{}'::jsonb))
  loop
    if not (v_field = any (public.uscg_fields())) then
      raise exception 'Unknown USCG field %', v_field;
    end if;
    for v_value in
      select nullif(btrim(x #>> '{}'), '') from jsonb_array_elements(v_values) x
    loop
      continue when v_value is null;
      if v_field = any (public.uscg_multi_fields()) then
        select id, value into v_latest from public.uscg_observations
         where vessel_id = v_id and field = v_field and value = v_value
         order by id desc limit 1;
      else
        select id, value into v_latest from public.uscg_observations
         where vessel_id = v_id and field = v_field
         order by id desc limit 1;
      end if;

      if v_latest.id is not null and v_latest.value = v_value then
        update public.uscg_observations
           set last_seen_at = greatest(last_seen_at, p_fetched_at),
               first_seen_at = least(first_seen_at, p_fetched_at)
         where id = v_latest.id;
      else
        insert into public.uscg_observations (vessel_id, field, value, source, source_ref, first_seen_at, last_seen_at, run_id)
        values (v_id, v_field, v_value, p_source, p_source_ref, p_fetched_at, p_fetched_at, p_run);
        if v_latest.id is not null then
          v_changed := v_changed + 1;
        end if;
      end if;
    end loop;
  end loop;

  -- Link to a member's hull when a key matches exactly one.
  if (select hull_id from public.uscg_vessels where id = v_id) is null then
    if v_hin is not null then
      select case when count(*) = 1 then min(id::text)::uuid end into v_hull
        from public.hulls where public.normalize_hin(hin) = v_hin;
      v_match := 'hin';
    end if;
    if v_hull is null and v_on is not null then
      select id into v_hull from public.hulls where public.normalize_official_number(official_number) = v_on;
      v_match := 'official_number';
    end if;
    if v_hull is not null and not exists (select 1 from public.uscg_vessels where hull_id = v_hull) then
      update public.uscg_vessels set hull_id = v_hull, match = v_match where id = v_id;
      if v_on is not null then
        update public.hulls set official_number = v_on
         where id = v_hull and official_number is null
           and not exists (select 1 from public.hulls h where public.normalize_official_number(h.official_number) = v_on);
      end if;
      v_linked := 1;
    end if;
  end if;

  if p_run is not null then
    update public.uscg_import_runs
       set vessels_seen = vessels_seen + 1,
           values_changed = values_changed + v_changed,
           hulls_linked = hulls_linked + v_linked
     where id = p_run;
  end if;

  return v_id;
end $$;


-- ---------------------------------------------------------------------------
-- What an owner or captain sees for their own hull
-- ---------------------------------------------------------------------------

-- Current Coast Guard values for one hull, never the sensitive fields.
create or replace function public.hull_uscg_record(p_hull uuid)
returns table (field text, value text, source public.uscg_source, source_ref text, first_seen_at timestamptz, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.field, c.value, c.source, c.source_ref, c.first_seen_at, c.last_seen_at
    from public.uscg_vessels v
    join public.uscg_current c on c.vessel_id = v.id
   where v.hull_id = p_hull
     and not c.sensitive
     and (public.is_hull_member(p_hull) or public.is_editor())
   order by c.field, c.value
$$;


-- ---------------------------------------------------------------------------
-- Row-level security: editors only
-- ---------------------------------------------------------------------------

alter table public.uscg_import_runs enable row level security;
alter table public.uscg_vessels enable row level security;
alter table public.uscg_observations enable row level security;

create policy uscg_runs_editor on public.uscg_import_runs for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
create policy uscg_vessels_editor on public.uscg_vessels for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
create policy uscg_observations_editor on public.uscg_observations for all to authenticated
  using (public.is_editor()) with check (public.is_editor());

revoke all on public.uscg_import_runs, public.uscg_vessels, public.uscg_observations,
              public.uscg_current, public.uscg_changes from anon;
grant select, insert, update, delete on public.uscg_import_runs, public.uscg_vessels, public.uscg_observations to authenticated;
grant select on public.uscg_current, public.uscg_changes to authenticated;
revoke execute on function public.uscg_ingest(uuid, public.uscg_source, text, timestamptz, jsonb) from public, anon;
grant execute on function public.uscg_ingest(uuid, public.uscg_source, text, timestamptz, jsonb) to authenticated;
revoke execute on function public.hull_uscg_record(uuid) from public, anon;
grant execute on function public.hull_uscg_record(uuid) to authenticated;

-- The scheduled import signs in with the service role key, which bypasses
-- row-level security. Supabase grants it these already; stated for clarity.
grant select, insert, update, delete on public.uscg_import_runs, public.uscg_vessels, public.uscg_observations to service_role;
grant select on public.uscg_current, public.uscg_changes, public.hulls to service_role;
grant update (official_number) on public.hulls to service_role;
grant execute on function public.uscg_ingest(uuid, public.uscg_source, text, timestamptz, jsonb) to service_role;
