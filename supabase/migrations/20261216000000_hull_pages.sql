-- Hull pages: one public page for each documented vessel we hold, and the
-- YachtWorld listings an editor has matched to it by hand.
--
-- The Coast Guard tables stay editors only. The public reads them through the
-- two security definer functions below, which return only the fields listed
-- in uscg_public_fields(): never the managing owner, certificates or call sign.
--
-- YachtWorld: we keep the address of a listing an editor matched to a hull,
-- how sure the match is and the day it was checked. Nothing else from the
-- listing (price, location, photos, text) is stored, and nothing is fetched
-- from YachtWorld. Boats Group's terms forbid copying or monitoring listings;
-- a plain link to the listing sends the reader to YachtWorld itself.


-- ---------------------------------------------------------------------------
-- Which Coast Guard fields the public may see
-- ---------------------------------------------------------------------------

create or replace function public.uscg_public_fields()
returns text[] language sql immutable as $$
  select array[
    'vessel_name', 'official_number', 'hin',
    'builder', 'place_built', 'year_built', 'hull_material',
    'length_ft', 'breadth_ft', 'depth_ft', 'gross_tons', 'net_tons',
    'hailing_port', 'service_type', 'service_subtype', 'status'
  ]
$$;


-- ---------------------------------------------------------------------------
-- Listing links
-- ---------------------------------------------------------------------------

create type public.listing_match as enum ('strong', 'likely', 'possible');

create table public.hull_listing_links (
  id uuid primary key default gen_random_uuid(),
  official_number text not null,          -- normalized; the vessel may be imported after the link
  url text not null check (url ~ '^https://www\.yachtworld\.com/yacht/[A-Za-z0-9._~/-]+$' and length(url) <= 300),
  match public.listing_match not null,
  checked_on date not null,               -- the day an editor last saw the listing open
  created_by uuid default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  unique (official_number, url),
  check (official_number = public.normalize_official_number(official_number))
);

create index hull_listing_links_on_idx on public.hull_listing_links (official_number);

alter table public.hull_listing_links enable row level security;
create policy listing_links_editor on public.hull_listing_links for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
revoke all on public.hull_listing_links from anon;
grant select, insert, update, delete on public.hull_listing_links to authenticated;
grant select, insert, update, delete on public.hull_listing_links to service_role;


-- ---------------------------------------------------------------------------
-- The register: every vessel, one row each, for browsing
-- ---------------------------------------------------------------------------

-- p_query matches the name, official number or HIN. p_builder is exact.
-- p_listed: only vessels with a strong or likely YachtWorld match.
create or replace function public.hull_register(
  p_query text default null,
  p_builder text default null,
  p_listed boolean default false,
  p_sort text default 'name',
  p_limit int default 50,
  p_offset int default 0
) returns table (
  official_number text,
  vessel_name text,
  builder text,
  year_built int,
  length_ft numeric,
  hailing_port text,
  listings int,
  total bigint
) language sql stable security definer set search_path = public as $$
  with v as (
    select v.id, v.official_number,
           max(c.value) filter (where c.field = 'vessel_name') as vessel_name,
           max(c.value) filter (where c.field = 'builder') as builder,
           max(c.value) filter (where c.field = 'year_built') as year_built,
           max(c.value) filter (where c.field = 'length_ft') as length_ft,
           max(c.value) filter (where c.field = 'hailing_port') as hailing_port,
           max(c.value) filter (where c.field = 'hin') as hin
      from public.uscg_vessels v
      join public.uscg_current c on c.vessel_id = v.id and c.field = any (public.uscg_public_fields())
     where v.official_number is not null
     group by v.id, v.official_number
  ), l as (
    select official_number, count(*) filter (where match in ('strong', 'likely'))::int as n
      from public.hull_listing_links group by official_number
  ), hits as (
    select v.official_number, v.vessel_name, v.builder,
           case when v.year_built ~ '^\d{4}$' then v.year_built::int end as year_built,
           case when v.length_ft ~ '^\d+(\.\d+)?$' then v.length_ft::numeric end as length_ft,
           v.hailing_port, coalesce(l.n, 0) as listings
      from v left join l on l.official_number = v.official_number
     where (p_query is null or btrim(p_query) = ''
            or v.vessel_name ilike '%' || btrim(p_query) || '%'
            or v.official_number = public.normalize_official_number(p_query)
            or public.normalize_hin(v.hin) = public.normalize_hin(p_query))
       and (p_builder is null or p_builder = '' or v.builder = p_builder)
       and (not coalesce(p_listed, false) or coalesce(l.n, 0) > 0)
  )
  select h.*, count(*) over () as total
    from hits h
   order by
     case when p_sort = 'year' then h.year_built end desc nulls last,
     case when p_sort = 'length' then h.length_ft end desc nulls last,
     case when p_sort = 'builder' then h.builder end,
     h.vessel_name, h.official_number
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

-- Builders in the register, with how many vessels each, for the filter.
create or replace function public.hull_register_builders()
returns table (builder text, vessels bigint)
language sql stable security definer set search_path = public as $$
  select c.value, count(distinct c.vessel_id)
    from public.uscg_current c
    join public.uscg_vessels v on v.id = c.vessel_id and v.official_number is not null
   where c.field = 'builder'
   group by c.value
   order by count(distinct c.vessel_id) desc, c.value
$$;


-- ---------------------------------------------------------------------------
-- One hull page
-- ---------------------------------------------------------------------------

-- The public Coast Guard values for one vessel, by official number.
create or replace function public.hull_page(p_official_number text)
returns table (field text, value text, source public.uscg_source, source_ref text, first_seen_at timestamptz, last_seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.field, c.value, c.source, c.source_ref, c.first_seen_at, c.last_seen_at
    from public.uscg_vessels v
    join public.uscg_current c on c.vessel_id = v.id
   where v.official_number = public.normalize_official_number(p_official_number)
     and c.field = any (public.uscg_public_fields())
   order by c.field, c.value
$$;

-- Earlier names and hailing ports, as far back as our imports go.
create or replace function public.hull_page_changes(p_official_number text)
returns table (field text, old_value text, new_value text, changed_by timestamptz, source_ref text)
language sql stable security definer set search_path = public as $$
  select c.field, c.old_value, c.new_value, c.changed_by, c.source_ref
    from public.uscg_vessels v
    join public.uscg_changes c on c.vessel_id = v.id
   where v.official_number = public.normalize_official_number(p_official_number)
     and c.field in ('vessel_name', 'hailing_port')
   order by c.changed_by desc
$$;

create or replace function public.hull_page_listings(p_official_number text)
returns table (url text, match public.listing_match, checked_on date)
language sql stable security definer set search_path = public as $$
  select l.url, l.match, l.checked_on
    from public.hull_listing_links l
   where l.official_number = public.normalize_official_number(p_official_number)
   order by l.match, l.checked_on desc, l.url
$$;

revoke execute on function public.hull_register(text, text, boolean, text, int, int) from public;
revoke execute on function public.hull_register_builders() from public;
revoke execute on function public.hull_page(text) from public;
revoke execute on function public.hull_page_changes(text) from public;
revoke execute on function public.hull_page_listings(text) from public;
grant execute on function public.hull_register(text, text, boolean, text, int, int) to anon, authenticated;
grant execute on function public.hull_register_builders() to anon, authenticated;
grant execute on function public.hull_page(text) to anon, authenticated;
grant execute on function public.hull_page_changes(text) to anon, authenticated;
grant execute on function public.hull_page_listings(text) to anon, authenticated;
