-- Security hardening from the Supabase security advisor, first run against
-- the live project on 2026-12-15.

-- Pure helper functions: pin search_path so a caller can't shadow anything
-- they call. They only use built-ins from pg_catalog, which is always searched.
alter function public.length_band(numeric) set search_path = '';
alter function public.confidence_for(int) set search_path = '';
alter function public.normalize_hin(text) set search_path = '';
alter function public.normalize_official_number(text) set search_path = '';
alter function public.uscg_fields() set search_path = '';
alter function public.uscg_multi_fields() set search_path = '';

-- Trigger functions are not meant to be called through the API. Triggers
-- still fire: EXECUTE is checked when a trigger is created, not when it runs.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.add_creator_as_owner() from public, anon, authenticated;

-- Membership checks are used by policies that apply to signed-in users only,
-- so visitors who are not signed in don't need them.
-- is_editor() stays callable by anon: the cost_submissions insert trigger
-- calls it when a reader sends a cost without signing in.
revoke execute on function public.is_hull_member(uuid) from public, anon;
revoke execute on function public.is_hull_owner(uuid) from public, anon;
revoke execute on function public.is_shop_member(uuid) from public, anon;
grant execute on function public.is_hull_member(uuid) to authenticated;
grant execute on function public.is_hull_owner(uuid) to authenticated;
grant execute on function public.is_shop_member(uuid) to authenticated;
