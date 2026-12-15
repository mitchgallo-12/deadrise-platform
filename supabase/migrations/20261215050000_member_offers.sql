-- Members offering their own boats, and "you might like" suggestions built
-- from those offers.
--
-- Nothing here comes from listing sites. Boats Group's terms (YachtWorld,
-- Boat Trader, boats.com) forbid copying or monitoring their listings, so the
-- only boats suggested are ones their owners have put forward on Deadrise.
-- The site links out to YachtWorld's own search pages instead; see
-- src/lib/listings/links.ts.

-- Builders: members may add one that isn't in the list yet, as with shops.
create policy builders_insert on public.builders for insert to authenticated with check (true);

create type public.offer_status as enum ('for sale', 'open to offers');

-- One row per boat its owner has put forward. A hull stays private until this
-- row exists, and even then other members see only what suggested_boats()
-- returns, never the log or the Coast Guard record.
create table public.hull_offers (
  hull_id uuid primary key references public.hulls (id) on delete cascade,
  status public.offer_status not null,
  asking_usd numeric(14,2) check (asking_usd > 0),
  note text check (length(note) <= 1000),
  show_name boolean not null default true,  -- owners may keep the boat's name back
  created_by uuid not null default auth.uid() references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger hull_offers_touch
  before update on public.hull_offers
  for each row execute function public.touch_updated_at();

revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- A member asking about a boat that is offered. The owner sees the question
-- and the contact the member chose to give; nothing else about them.
create table public.offer_inquiries (
  id uuid primary key default gen_random_uuid(),
  hull_id uuid not null references public.hulls (id) on delete cascade,
  from_user uuid not null default auth.uid() references auth.users (id) on delete cascade,
  contact text not null check (length(contact) between 3 and 200),
  message text not null check (length(message) between 3 and 2000),
  created_at timestamptz not null default now()
);

create index offer_inquiries_hull_idx on public.offer_inquiries (hull_id, created_at desc);

-- Security definer so the insert policy can check that the boat is offered
-- without the asker being able to read hull_offers.
create or replace function public.is_offered(p_hull uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hull_offers where hull_id = p_hull)
$$;

revoke execute on function public.is_offered(uuid) from public, anon;
grant execute on function public.is_offered(uuid) to authenticated;

alter table public.hull_offers enable row level security;
alter table public.offer_inquiries enable row level security;

create policy offers_owner_read on public.hull_offers for select to authenticated
  using (public.is_hull_owner(hull_id) or public.is_editor());
create policy offers_owner_insert on public.hull_offers for insert to authenticated
  with check (public.is_hull_owner(hull_id) and created_by = auth.uid());
create policy offers_owner_update on public.hull_offers for update to authenticated
  using (public.is_hull_owner(hull_id)) with check (public.is_hull_owner(hull_id));
create policy offers_owner_delete on public.hull_offers for delete to authenticated
  using (public.is_hull_owner(hull_id) or public.is_editor());

create policy inquiries_insert on public.offer_inquiries for insert to authenticated
  with check (from_user = auth.uid() and public.is_offered(hull_id) and not public.is_hull_member(hull_id));
create policy inquiries_read on public.offer_inquiries for select to authenticated
  using (from_user = auth.uid() or public.is_hull_owner(hull_id) or public.is_editor());
create policy inquiries_owner_delete on public.offer_inquiries for delete to authenticated
  using (public.is_hull_owner(hull_id) or public.is_editor());

grant select, insert, update, delete on public.hull_offers, public.offer_inquiries to authenticated;

-- "You might like": boats other members have put forward that resemble one of
-- the caller's own. Each offered boat is paired with the caller's boat it is
-- closest to. Scoring, highest first:
--   same builder 5, same type 3, length within 10% 3 (within 20% 1),
--   year within 3 2 (within 8 1), same engine make 1.
-- A suggestion needs the same builder or the same type, length within 25%,
-- and a score of 5 or more. Keep the reasons in step with suggestionReasons()
-- in src/lib/listings/suggest.ts.
create or replace function public.suggested_boats(p_limit int default 12)
returns table (
  hull_id uuid,
  name text,
  builder text,
  hull_type public.hull_type,
  length_ft numeric,
  year int,
  engine_make text,
  engine_model text,
  engine_count int,
  home_port text,
  status public.offer_status,
  asking_usd numeric,
  note text,
  listed_on date,
  like_hull_id uuid,
  like_hull_name text,
  same_builder boolean,
  same_type boolean,
  length_diff_pct int,
  year_diff int,
  same_engine boolean,
  score int
) language sql stable security definer set search_path = public as $$
  with mine as (
    select h.* from public.hulls h
     where exists (select 1 from public.hull_members m where m.hull_id = h.id and m.user_id = auth.uid())
  ),
  offered as (
    select h.*, o.status, o.asking_usd, o.note, o.show_name, o.created_at as offered_at
      from public.hull_offers o
      join public.hulls h on h.id = o.hull_id
     where not exists (select 1 from public.hull_members m where m.hull_id = h.id and m.user_id = auth.uid())
  ),
  pairs as (
    select c.id as cand_id, m.id as mine_id, m.name as mine_name,
           (c.builder_id is not null and c.builder_id = m.builder_id) as same_builder,
           (c.hull_type = m.hull_type) as same_type,
           round(abs(c.length_ft - m.length_ft) / m.length_ft * 100)::int as length_diff_pct,
           abs(c.year - m.year) as year_diff,
           (c.engine_make is not null and lower(c.engine_make) = lower(m.engine_make)) as same_engine
      from offered c cross join mine m
  ),
  scored as (
    select p.*,
           (case when p.same_builder then 5 else 0 end
          + case when p.same_type then 3 else 0 end
          + case when p.length_diff_pct <= 10 then 3 when p.length_diff_pct <= 20 then 1 else 0 end
          + case when p.year_diff <= 3 then 2 when p.year_diff <= 8 then 1 else 0 end
          + case when p.same_engine then 1 else 0 end) as score
      from pairs p
     where (p.same_builder or p.same_type) and p.length_diff_pct <= 25
  ),
  best as (
    select distinct on (s.cand_id) s.*
      from scored s
     where s.score >= 5
     order by s.cand_id, s.score desc, s.length_diff_pct
  )
  select c.id,
         case when c.show_name then c.name end,
         b.name,
         c.hull_type,
         c.length_ft,
         c.year,
         c.engine_make,
         c.engine_model,
         c.engine_count,
         c.home_port,
         c.status,
         c.asking_usd,
         c.note,
         c.offered_at::date,
         best.mine_id,
         best.mine_name,
         best.same_builder,
         best.same_type,
         best.length_diff_pct,
         best.year_diff,
         best.same_engine,
         best.score
    from best
    join offered c on c.id = best.cand_id
    left join public.builders b on b.id = c.builder_id
   order by best.score desc, c.offered_at desc
   limit greatest(1, least(coalesce(p_limit, 12), 50))
$$;

revoke execute on function public.suggested_boats(int) from public, anon;
grant execute on function public.suggested_boats(int) to authenticated;
