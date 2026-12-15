-- Deadrise platform, collect-by-hand phase.
-- Hulls, signed service logs, market data entered by editors or imported
-- from broker spreadsheets, and reader-sent costs for Soundings.
--
-- Written for Supabase (Postgres 15+): relies on the auth schema, auth.uid()
-- and the anon / authenticated roles that Supabase provides.


-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  is_editor boolean not null default false,
  created_at timestamptz not null default now()
);

-- A profile row is created for every new sign-in.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_editor()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_editor from public.profiles where id = auth.uid()), false)
$$;

-- ---------------------------------------------------------------------------
-- Builders, hulls and who may see them
-- ---------------------------------------------------------------------------

create type public.hull_type as enum ('convertible', 'express', 'center console', 'walkaround', 'other');

create table public.builders (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  town text,
  state text,
  created_at timestamptz not null default now()
);

create table public.hulls (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  hin text unique,                       -- hull identification number, when known
  builder_id uuid references public.builders (id),
  builder_hull_no text,                  -- the yard's own hull number
  hull_type public.hull_type not null default 'convertible',
  length_ft numeric(5,1) not null check (length_ft between 10 and 300),
  year int not null check (year between 1900 and 2100),
  engine_make text,                      -- CAT, MAN, MTU ...
  engine_model text,                     -- C32, V12-1900 ...
  engine_count int not null default 2 check (engine_count between 0 and 6),
  equipment text[] not null default '{}', -- Seakeeper 16, electronics package ...
  home_port text,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create type public.hull_role as enum ('owner', 'captain');

create table public.hull_members (
  hull_id uuid not null references public.hulls (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.hull_role not null,
  created_at timestamptz not null default now(),
  primary key (hull_id, user_id)
);

create or replace function public.is_hull_member(p_hull uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hull_members where hull_id = p_hull and user_id = auth.uid())
$$;

create or replace function public.is_hull_owner(p_hull uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hull_members
                 where hull_id = p_hull and user_id = auth.uid() and role = 'owner')
$$;

-- Whoever registers a hull becomes its first owner.
create or replace function public.add_creator_as_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.hull_members (hull_id, user_id, role) values (new.id, new.created_by, 'owner');
  return new;
end $$;

create trigger hulls_add_owner
  after insert on public.hulls
  for each row execute function public.add_creator_as_owner();

-- ---------------------------------------------------------------------------
-- Shops (yards, engine shops, surveyors) and the people who sign for them
-- ---------------------------------------------------------------------------

create type public.shop_kind as enum
  ('yard', 'engine shop', 'electronics shop', 'surveyor', 'dealer technician', 'canvas and rigging', 'other');

create table public.shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind public.shop_kind not null,
  town text,
  state text,
  created_at timestamptz not null default now(),
  unique (name, town)
);

create table public.shop_members (
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (shop_id, user_id)
);

create or replace function public.is_shop_member(p_shop uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.shop_members where shop_id = p_shop and user_id = auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- Service log
-- ---------------------------------------------------------------------------

create type public.entry_status as enum ('owner_logged', 'awaiting_signature', 'signed', 'declined');
create type public.job_category as enum
  ('engine', 'stabilizer', 'electronics', 'hull and bottom', 'survey', 'rigging and canvas', 'other');

create table public.service_entries (
  id uuid primary key default gen_random_uuid(),
  hull_id uuid not null references public.hulls (id) on delete cascade,
  performed_on date not null,
  engine_hours int check (engine_hours >= 0),
  category public.job_category not null default 'other',
  equipment text,                        -- what was worked on, for search: "CAT C32", "Seakeeper 16"
  job text not null check (length(job) between 3 and 2000),
  parts text,
  cost_usd numeric(12,2) check (cost_usd >= 0),
  days_out_of_service int check (days_out_of_service >= 0),
  shop_id uuid references public.shops (id),
  status public.entry_status not null default 'owner_logged',
  logged_by uuid not null default auth.uid() references auth.users (id),
  signed_by uuid references auth.users (id),
  signed_at timestamptz,
  shop_note text,
  cost_visible_to_buyers boolean not null default false,
  created_at timestamptz not null default now()
);

create index service_entries_hull_idx on public.service_entries (hull_id, performed_on desc);
create index service_entries_shop_idx on public.service_entries (shop_id, status);
create index service_entries_search_idx on public.service_entries (category, equipment);

-- New entries: the status follows from whether a shop is named, and nobody
-- can create an entry that claims to be signed already.
create or replace function public.service_entry_before_insert()
returns trigger language plpgsql set search_path = public as $$
begin
  new.logged_by := coalesce(auth.uid(), new.logged_by);
  new.status := case when new.shop_id is null then 'owner_logged' else 'awaiting_signature' end;
  new.signed_by := null;
  new.signed_at := null;
  new.shop_note := null;
  return new;
end $$;

create trigger service_entries_before_insert
  before insert on public.service_entries
  for each row execute function public.service_entry_before_insert();

-- Edits: a signed entry is frozen apart from the owner's choice to show the
-- cost to buyers, and status only moves through sign_service_entry().
create or replace function public.service_entry_before_update()
returns trigger language plpgsql set search_path = public as $$
begin
  if current_setting('deadrise.signing', true) = 'on' then
    return new;
  end if;

  if old.status = 'signed' then
    if (to_jsonb(new) - 'cost_visible_to_buyers') is distinct from (to_jsonb(old) - 'cost_visible_to_buyers') then
      raise exception 'A signed entry cannot be changed. Add a new entry instead.';
    end if;
    return new;
  end if;

  if new.status is distinct from old.status
     or new.signed_by is distinct from old.signed_by
     or new.signed_at is distinct from old.signed_at
     or new.shop_note is distinct from old.shop_note
     or new.logged_by is distinct from old.logged_by then
    raise exception 'Status and signature fields change only through sign_service_entry().';
  end if;

  -- Naming or changing the shop on an unsigned entry asks that shop to sign.
  if new.shop_id is distinct from old.shop_id then
    new.status := case when new.shop_id is null then 'owner_logged' else 'awaiting_signature' end;
  end if;
  return new;
end $$;

create trigger service_entries_before_update
  before update on public.service_entries
  for each row execute function public.service_entry_before_update();

-- A member of the named shop signs (or declines) an entry.
create or replace function public.sign_service_entry(p_entry uuid, p_approve boolean, p_note text default null)
returns public.entry_status language plpgsql security definer set search_path = public as $$
declare
  v_shop uuid;
  v_status public.entry_status;
begin
  select shop_id, status into v_shop, v_status from public.service_entries where id = p_entry for update;
  if not found then
    raise exception 'No such entry.';
  end if;
  if v_shop is null or not public.is_shop_member(v_shop) then
    raise exception 'Only the shop named on the entry can sign it.';
  end if;
  if v_status <> 'awaiting_signature' then
    raise exception 'This entry is not waiting for a signature.';
  end if;

  perform set_config('deadrise.signing', 'on', true);
  update public.service_entries
     set status = case when p_approve then 'signed'::public.entry_status else 'declined'::public.entry_status end,
         signed_by = auth.uid(),
         signed_at = now(),
         shop_note = p_note
   where id = p_entry;
  perform set_config('deadrise.signing', 'off', true);

  return case when p_approve then 'signed'::public.entry_status else 'declined'::public.entry_status end;
end $$;

-- Search across every member's signed work without exposing any one boat:
-- aggregates only, from signed entries only, and nothing below three jobs.
create or replace function public.search_signed_work(p_query text default null, p_category public.job_category default null)
returns table (
  equipment text,
  category public.job_category,
  jobs int,
  cost_p25 numeric,
  cost_median numeric,
  cost_p75 numeric,
  days_min int,
  days_max int,
  shop_kinds text[],
  towns text[]
) language sql stable security definer set search_path = public as $$
  select lower(e.equipment),
         e.category,
         count(*)::int,
         round(percentile_cont(0.25) within group (order by e.cost_usd)::numeric, -2),
         round(percentile_cont(0.5)  within group (order by e.cost_usd)::numeric, -2),
         round(percentile_cont(0.75) within group (order by e.cost_usd)::numeric, -2),
         min(e.days_out_of_service),
         max(e.days_out_of_service),
         array_agg(distinct s.kind::text),
         array_agg(distinct s.town) filter (where s.town is not null)
    from public.service_entries e
    join public.shops s on s.id = e.shop_id
   where e.status = 'signed'
     and e.equipment is not null
     and (p_query is null or e.equipment ilike '%' || p_query || '%')
     and (p_category is null or e.category = p_category)
   group by lower(e.equipment), e.category
  having count(*) >= 3
   order by count(*) desc
$$;

-- ---------------------------------------------------------------------------
-- Market data: listings, price changes and sales. Editors only.
-- ---------------------------------------------------------------------------

create type public.listing_status as enum ('listed', 'under contract', 'sold', 'withdrawn');
create type public.sale_verification as enum ('broker_document', 'broker_reported', 'owner_reported', 'editor_estimate');

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  source_name text not null,             -- the broker or person who sent the file
  filename text,
  row_count int not null default 0,
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  hull_id uuid references public.hulls (id),
  description text not null,             -- "61 ft convertible, 2016, twin CAT C32"
  hull_type public.hull_type not null,
  length_ft numeric(5,1) not null,
  year int not null,
  engine_hours int,
  source text not null,                  -- broker or site name, entered by hand
  url text,
  first_listed_on date not null,
  asking_usd numeric(14,2) not null check (asking_usd > 0),
  status public.listing_status not null default 'listed',
  entered_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.price_events (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  on_date date not null,
  asking_usd numeric(14,2) not null check (asking_usd > 0),
  created_at timestamptz not null default now()
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  hull_id uuid references public.hulls (id),
  listing_id uuid references public.listings (id),
  builder_name text,
  hull_type public.hull_type not null,
  length_ft numeric(5,1) not null check (length_ft between 10 and 300),
  year int not null check (year between 1900 and 2100),
  engine_hours int check (engine_hours >= 0),
  sold_on date not null,
  price_usd numeric(14,2) not null check (price_usd > 0),
  source_name text not null,
  verification public.sale_verification not null default 'broker_reported',
  import_batch_id uuid references public.import_batches (id) on delete set null,
  entered_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now()
);

create index sales_segment_idx on public.sales (hull_type, length_ft, sold_on);

-- Length bands used across the site. Keep in step with src/lib/segments.ts.
create or replace function public.length_band(p_length numeric)
returns text language sql immutable as $$
  select case
    when p_length < 35 then 'under 35 ft'
    when p_length < 46 then '35–45 ft'
    when p_length < 56 then '46–55 ft'
    when p_length < 66 then '56–65 ft'
    else '66 ft and up'
  end
$$;

-- Confidence labels. Keep in step with confidenceFor() in src/lib/valuation.ts.
create or replace function public.confidence_for(p_count int)
returns text language sql immutable as $$
  select case
    when p_count < 5 then 'insufficient'
    when p_count < 15 then 'low'
    when p_count < 30 then 'medium'
    else 'high'
  end
$$;

-- Public market figures: aggregates only, never a single sale or its source.
-- Segments with fewer than five sales return no range.
create or replace function public.market_segments(p_months int default 24)
returns table (
  hull_type public.hull_type,
  band text,
  sales_count int,
  p25 numeric,
  median numeric,
  p75 numeric,
  confidence text
) language sql stable security definer set search_path = public as $$
  with s as (
    select s.hull_type, public.length_band(s.length_ft) as band, s.price_usd
      from public.sales s
     where s.sold_on >= (current_date - make_interval(months => p_months))
       and s.verification <> 'editor_estimate'
  )
  select s.hull_type,
         s.band,
         count(*)::int,
         case when count(*) >= 5 then round(percentile_cont(0.25) within group (order by s.price_usd)::numeric, -3) end,
         case when count(*) >= 5 then round(percentile_cont(0.5)  within group (order by s.price_usd)::numeric, -3) end,
         case when count(*) >= 5 then round(percentile_cont(0.75) within group (order by s.price_usd)::numeric, -3) end,
         public.confidence_for(count(*)::int)
    from s
   group by s.hull_type, s.band
   order by s.hull_type, min(s.price_usd)
$$;

-- ---------------------------------------------------------------------------
-- Soundings: costs readers send in. Anyone may send; editors review.
-- ---------------------------------------------------------------------------

create type public.submission_status as enum ('new', 'accepted', 'rejected');

create table public.cost_submissions (
  id uuid primary key default gen_random_uuid(),
  what text not null check (length(what) between 3 and 300),
  category public.job_category not null default 'other',
  boat text,                             -- "2016 61 ft convertible"
  cost_usd numeric(12,2) check (cost_usd >= 0),
  shop_and_town text,
  contact_email text,
  status public.submission_status not null default 'new',
  editor_note text,
  created_at timestamptz not null default now()
);

create or replace function public.cost_submission_before_insert()
returns trigger language plpgsql set search_path = public as $$
begin
  if not public.is_editor() then
    new.status := 'new';
    new.editor_note := null;
  end if;
  return new;
end $$;

create trigger cost_submissions_before_insert
  before insert on public.cost_submissions
  for each row execute function public.cost_submission_before_insert();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.builders enable row level security;
alter table public.hulls enable row level security;
alter table public.hull_members enable row level security;
alter table public.shops enable row level security;
alter table public.shop_members enable row level security;
alter table public.service_entries enable row level security;
alter table public.import_batches enable row level security;
alter table public.listings enable row level security;
alter table public.price_events enable row level security;
alter table public.sales enable row level security;
alter table public.cost_submissions enable row level security;

-- profiles
create policy profiles_self_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_editor());
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid() and is_editor = public.is_editor());

-- builders and shops: readable by members; members may add a shop they use
create policy builders_read on public.builders for select to authenticated using (true);
create policy builders_editor_write on public.builders for all to authenticated
  using (public.is_editor()) with check (public.is_editor());

create policy shops_read on public.shops for select to authenticated using (true);
create policy shops_insert on public.shops for insert to authenticated with check (true);
create policy shops_editor_update on public.shops for update to authenticated
  using (public.is_editor()) with check (public.is_editor());

create policy shop_members_read on public.shop_members for select to authenticated
  using (user_id = auth.uid() or public.is_editor());
create policy shop_members_editor_write on public.shop_members for all to authenticated
  using (public.is_editor()) with check (public.is_editor());

-- hulls: visible to their owners and captains, and to editors
-- created_by is included so the person registering a hull can read it back in
-- the same statement, before the owner row added by the trigger is visible.
create policy hulls_read on public.hulls for select to authenticated
  using (public.is_hull_member(id) or created_by = auth.uid() or public.is_editor());
create policy hulls_insert on public.hulls for insert to authenticated
  with check (created_by = auth.uid());
create policy hulls_owner_update on public.hulls for update to authenticated
  using (public.is_hull_owner(id) or public.is_editor())
  with check (public.is_hull_owner(id) or public.is_editor());

create policy hull_members_read on public.hull_members for select to authenticated
  using (user_id = auth.uid() or public.is_hull_owner(hull_id) or public.is_editor());
create policy hull_members_owner_add on public.hull_members for insert to authenticated
  with check (public.is_hull_owner(hull_id) or public.is_editor());
create policy hull_members_owner_remove on public.hull_members for delete to authenticated
  using ((public.is_hull_owner(hull_id) and user_id <> auth.uid()) or public.is_editor());

-- service entries: hull members log and read; the named shop reads its own
create policy entries_read on public.service_entries for select to authenticated
  using (public.is_hull_member(hull_id)
         or (shop_id is not null and public.is_shop_member(shop_id))
         or public.is_editor());
create policy entries_insert on public.service_entries for insert to authenticated
  with check (public.is_hull_member(hull_id));
create policy entries_update on public.service_entries for update to authenticated
  using (public.is_hull_member(hull_id)) with check (public.is_hull_member(hull_id));
create policy entries_delete on public.service_entries for delete to authenticated
  using (public.is_hull_owner(hull_id) and status <> 'signed');

-- market data: editors only
create policy batches_editor on public.import_batches for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
create policy listings_editor on public.listings for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
create policy price_events_editor on public.price_events for all to authenticated
  using (public.is_editor()) with check (public.is_editor());
create policy sales_editor on public.sales for all to authenticated
  using (public.is_editor()) with check (public.is_editor());

-- reader submissions: anyone may send, editors read and review
create policy submissions_insert on public.cost_submissions for insert to anon, authenticated
  with check (true);
create policy submissions_editor_read on public.cost_submissions for select to authenticated
  using (public.is_editor());
create policy submissions_editor_update on public.cost_submissions for update to authenticated
  using (public.is_editor()) with check (public.is_editor());

-- ---------------------------------------------------------------------------
-- Grants (Supabase grants these by default; stated here so the intent is plain)
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant insert on public.cost_submissions to anon;
revoke execute on function public.sign_service_entry(uuid, boolean, text) from public, anon;
grant execute on function public.sign_service_entry(uuid, boolean, text) to authenticated;
grant execute on function public.market_segments(int) to anon, authenticated;
revoke execute on function public.search_signed_work(text, public.job_category) from public, anon;
grant execute on function public.search_signed_work(text, public.job_category) to authenticated;
