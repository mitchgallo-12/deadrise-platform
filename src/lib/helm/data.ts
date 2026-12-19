// What the helm reads. Each function answers one panel or drawer, from the
// database, or from invented sample data when DEADRISE_SAMPLE is set.

import { searchVessels, type PsixSummary } from "@/lib/uscg/psix";
import type { LoadCondition } from "@/lib/hullWeight";
import type { UscgField } from "@/lib/uscg/record";
import type { Suggestion } from "@/lib/listings/suggest";
import { normalizeOfficialNumber } from "@/lib/listings/matches";
import { supabaseServer } from "@/lib/supabase/server";
import { isSampleMode, isVisitor, sample } from "./sample";

import { summariseLog } from "./summary";

export { summariseLog };

export type EntryStatus = "owner_logged" | "awaiting_signature" | "signed" | "declined";

export type EntryDetail = {
  id: string;
  performed_on: string;
  engine_hours: number | null;
  category: string;
  equipment: string | null;
  job: string;
  parts: string | null;
  cost_usd: number | null;
  status: EntryStatus;
  shop_note: string | null;
  cost_visible_to_buyers: boolean;
  /** "Name, town", or null when the owner or captain did the work. */
  shop: string | null;
};

export type HullBasics = {
  id: string;
  name: string;
  hull_type: string;
  length_ft: number;
  year: number;
  engine_make: string | null;
  engine_model: string | null;
  engine_count: number;
  home_port: string | null;
  builder?: string | null;
  equipment?: string[] | null;
  hin?: string | null;
  builder_hull_no?: string | null;
  displacement_lb?: number | null;
  displacement_condition?: LoadCondition | null;
  displacement_source?: string | null;
  /** The owner's brief: home water, use, crew. */
  brief?: string | null;
  /** How the builder met the brief. */
  answer?: string | null;
  /** What changed from the yard's previous hull, and what stayed. */
  from_last_build?: string | null;
};

export type HullSummary = HullBasics & {
  role: "owner" | "captain";
  jobs: number;
  signed: number;
  waiting: number;
  spend: number;
  lastOn: string | null;
  hours: number | null;
  hoursRun: { hours: number; since: string } | null;
  jobsLast30: number;
  recent: EntryDetail[];
};

export type Segment = {
  hull_type: string;
  band: string;
  sales_count: number;
  p25: number | null;
  median: number | null;
  p75: number | null;
  confidence: "insufficient" | "low" | "medium" | "high";
};

export type Overview = {
  user: { email: string | null } | null;
  isEditor: boolean;
  isShop: boolean;
  sample: boolean;
  hulls: HullSummary[];
  segments: Segment[];
  segmentsError: string | null;
  shopWaiting: number;
  editor: { submissions: number; sales: number; listings: number; watched: number } | null;
  /** Boats other members have put forward that resemble one of yours. */
  suggestions: Suggestion[];
  suggestionsError: string | null;
  /** The public Coast Guard register of hulls, for its panel on the console. */
  register: { total: number; listed: number; builders: { builder: string; vessels: number }[] } | null;
};

export type UscgRow = { field: UscgField; value: string; source_ref: string; last_seen_at: string };
export type ShopOption = { id: string; name: string; kind: string; town: string | null; state: string | null };
export type HullOffer = { status: "for sale" | "open to offers"; asking_usd: number | null; note: string | null; show_name: boolean; created_at: string };
export type Inquiry = { id: string; contact: string; message: string; created_at: string };
export type HullDetail = {
  hull: HullBasics;
  entries: EntryDetail[];
  shops: ShopOption[];
  uscg: UscgRow[];
  /** Only the owners see these three; captains get nulls and empty lists. */
  isOwner: boolean;
  offer: HullOffer | null;
  inquiries: Inquiry[];
  builders: string[];
};

export type SearchResult = {
  equipment: string;
  category: string;
  jobs: number;
  cost_p25: number;
  cost_median: number;
  cost_p75: number;
  days_min: number | null;
  days_max: number | null;
  shop_kinds: string[];
  towns: string[] | null;
};

export type ShopItem = {
  id: string;
  performed_on: string;
  engine_hours: number | null;
  job: string;
  parts: string | null;
  cost_usd: number | null;
  shop: string | null;
};

export type EditorDesk = {
  submissions: { id: string; created_at: string; category: string; what: string; boat: string | null; cost_usd: number | null; shop_and_town: string | null; contact_email: string | null }[];
  sales: { id: string; sold_on: string; price_usd: number; hull_type: string; length_ft: number; year: number; engine_hours: number | null; source_name: string; verification: string }[];
  listings: { id: string; description: string; asking_usd: number; first_listed_on: string; status: string; source: string; price_events: { on_date: string; asking_usd: number }[] | null }[];
  batches: { id: string; source_name: string; filename: string | null; row_count: number; created_at: string }[];
};

export type UscgValue = { field: UscgField; value: string; source_ref: string; first_seen_at: string; last_seen_at: string; sensitive: boolean };
export type UscgChange = { field: UscgField; old_value: string; new_value: string; changed_by: string; source_ref: string };
export type UscgDesk = {
  vessels: {
    id: string;
    name: string;
    watch: boolean;
    last_fetched_at: string | null;
    psix_vessel_id: number | null;
    hull_id: string | null;
    match: string | null;
    hullName: string | null;
    values: UscgValue[];
    changes: UscgChange[];
  }[];
  runs: { id: string; started_at: string; source: string; triggered_by: string; description: string; vessels_seen: number; values_changed: number; hulls_linked: number; error: string | null; finished_at: string | null }[];
  hulls: { id: string; name: string; year: number; length_ft: number }[];
};

type RawEntry = Omit<EntryDetail, "shop"> & { hull_id?: string; shops: { name: string; town: string | null } | null };
const ENTRY_COLS =
  "id, hull_id, performed_on, engine_hours, category, equipment, job, parts, cost_usd, status, shop_note, cost_visible_to_buyers, shops(name, town)";
const toEntry = ({ shops, ...e }: RawEntry): EntryDetail => ({
  ...e,
  shop: shops ? `${shops.name}${shops.town ? `, ${shops.town}` : ""}` : null,
});

// "*" rather than a column list, so the console keeps working whichever
// migrations the live database has had.
const HULL_COLS = "*, builders(name)";
type RawHull = Omit<HullBasics, "builder"> & { builders?: { name: string } | null };
const toHull = ({ builders, ...h }: RawHull): HullBasics => ({ ...h, builder: builders?.name ?? null });

/** Who is at the helm, and what they may see. */
async function session() {
  const db = await supabaseServer();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) return { db, user: null, isEditor: false, shopIds: [] as string[] };
  const [{ data: profile }, { data: shops }] = await Promise.all([
    db.from("profiles").select("is_editor").eq("id", user.id).maybeSingle(),
    db.from("shop_members").select("shop_id").eq("user_id", user.id),
  ]);
  return { db, user, isEditor: !!profile?.is_editor, shopIds: (shops ?? []).map((s) => s.shop_id as string) };
}

export async function overview(): Promise<Overview> {
  if (isSampleMode()) return sample.overview();
  const { db, user, isEditor, shopIds } = await session();
  const market = db.rpc("market_segments", { p_months: 24 });
  const reg = Promise.all([
    db.rpc("hull_register", { p_limit: 1 }),
    db.rpc("hull_register", { p_listed: true, p_limit: 1 }),
    db.rpc("hull_register_builders"),
  ]);

  let hulls: HullSummary[] = [];
  let shopWaiting = 0;
  let editor: Overview["editor"] = null;
  let suggestions: Suggestion[] = [];
  let suggestionsError: string | null = null;

  if (user) {
    const suggested = db.rpc("suggested_boats", { p_limit: 12 });
    const { data: members } = await db
      .from("hull_members")
      .select(`role, hulls(${HULL_COLS})`)
      .eq("user_id", user.id)
      .order("created_at");
    const rows = ((members ?? []) as unknown as { role: "owner" | "captain"; hulls: RawHull | null }[])
      .filter((r) => r.hulls)
      .map((r) => ({ role: r.role, hulls: toHull(r.hulls!) }));
    const ids = rows.map((r) => r.hulls!.id);
    const { data: entries } = ids.length
      ? await db.from("service_entries").select(ENTRY_COLS).in("hull_id", ids).order("performed_on", { ascending: false }).limit(2000)
      : { data: [] };
    const byHull = new Map<string, EntryDetail[]>();
    for (const raw of (entries ?? []) as unknown as RawEntry[]) {
      byHull.set(raw.hull_id!, [...(byHull.get(raw.hull_id!) ?? []), toEntry(raw)]);
    }
    hulls = rows.map(({ role, hulls: h }) => ({ ...h!, role, ...summariseLog(byHull.get(h!.id) ?? []) }));

    if (shopIds.length) {
      const { count } = await db
        .from("service_entries")
        .select("id", { count: "exact", head: true })
        .in("shop_id", shopIds)
        .eq("status", "awaiting_signature");
      shopWaiting = count ?? 0;
    }
    if (isEditor) {
      const head = { count: "exact" as const, head: true };
      const [subs, sales, listings, watched] = await Promise.all([
        db.from("cost_submissions").select("id", head).eq("status", "new"),
        db.from("sales").select("id", head),
        db.from("listings").select("id", head),
        db.from("uscg_vessels").select("id", head).eq("watch", true),
      ]);
      editor = { submissions: subs.count ?? 0, sales: sales.count ?? 0, listings: listings.count ?? 0, watched: watched.count ?? 0 };
    }
    const { data: sug, error: sugError } = await suggested;
    suggestions = ((sug ?? []) as Suggestion[]).map((x) => ({ ...x, length_ft: Number(x.length_ft), asking_usd: x.asking_usd == null ? null : Number(x.asking_usd) }));
    suggestionsError = sugError?.message ?? null;
  }

  const { data: segs, error } = await market;
  const [all, listed, builders] = await reg;
  const total = (r: { data: unknown }) => Number(((r.data ?? []) as { total: number }[])[0]?.total ?? 0);
  return {
    register: all.error
      ? null
      : {
          total: total(all),
          listed: total(listed),
          builders: ((builders.data ?? []) as { builder: string; vessels: number }[]).map((b) => ({ ...b, vessels: Number(b.vessels) })),
        },
    user: user ? { email: user.email ?? null } : null,
    isEditor,
    isShop: shopIds.length > 0,
    sample: false,
    hulls,
    segments: (segs ?? []) as Segment[],
    segmentsError: error?.message ?? null,
    shopWaiting,
    editor,
    suggestions,
    suggestionsError,
  };
}

export async function hullDetail(id: string): Promise<HullDetail | null> {
  if (isSampleMode()) return sample.hull(id);
  const { db, user } = await session();
  if (!user) return null;
  const [{ data: hull }, { data: entries }, { data: shops }, { data: uscg }, { data: member }, { data: offer }, { data: inquiries }, { data: builders }] =
    await Promise.all([
      db.from("hulls").select("*, builders(name)").eq("id", id).maybeSingle(),
      db.from("service_entries").select(ENTRY_COLS).eq("hull_id", id).order("performed_on", { ascending: false }),
      db.from("shops").select("id, name, kind, town, state").order("name"),
      db.rpc("hull_uscg_record", { p_hull: id }),
      db.from("hull_members").select("role").eq("hull_id", id).eq("user_id", user.id).maybeSingle(),
      db.from("hull_offers").select("status, asking_usd, note, show_name, created_at").eq("hull_id", id).maybeSingle(),
      db.from("offer_inquiries").select("id, contact, message, created_at").eq("hull_id", id).order("created_at", { ascending: false }),
      db.from("builders").select("name").order("name").limit(500),
    ]);
  if (!hull) return null;
  return {
    hull: toHull(hull as RawHull),
    entries: ((entries ?? []) as unknown as RawEntry[]).map(toEntry),
    shops: (shops ?? []) as ShopOption[],
    uscg: (uscg ?? []) as UscgRow[],
    isOwner: member?.role === "owner",
    offer: offer ? { ...(offer as HullOffer), asking_usd: offer.asking_usd == null ? null : Number(offer.asking_usd) } : null,
    inquiries: (inquiries ?? []) as Inquiry[],
    builders: (builders ?? []).map((b) => b.name as string),
  };
}

export async function market(): Promise<{ segments: Segment[]; error: string | null }> {
  if (isSampleMode()) return { segments: sample.market(), error: null };
  const db = await supabaseServer();
  const { data, error } = await db.rpc("market_segments", { p_months: 24 });
  return { segments: (data ?? []) as Segment[], error: error?.message ?? null };
}

/** Null when nobody is signed in. */
export async function searchLog(q: string | null, category: string | null): Promise<{ results: SearchResult[]; error: string | null } | null> {
  if (isSampleMode()) return isVisitor() ? null : { results: sample.search(q, category), error: null };
  const { db, user } = await session();
  if (!user) return null;
  const { data, error } = await db.rpc("search_signed_work", { p_query: q, p_category: category });
  return { results: (data ?? []) as SearchResult[], error: error?.message ?? null };
}

/** Null when nobody is signed in; linked false when the account has no shop. */
export async function shopQueue(): Promise<{ linked: boolean; items: ShopItem[] } | null> {
  if (isSampleMode()) return isVisitor() ? null : { linked: true, items: sample.shopQueue() };
  const { db, user, shopIds } = await session();
  if (!user) return null;
  if (!shopIds.length) return { linked: false, items: [] };
  const { data } = await db
    .from("service_entries")
    .select("id, performed_on, engine_hours, job, parts, cost_usd, shops(name, town)")
    .in("shop_id", shopIds)
    .eq("status", "awaiting_signature")
    .order("performed_on");
  const items = ((data ?? []) as unknown as (Omit<ShopItem, "shop"> & { shops: { name: string; town: string | null } | null })[]).map(
    ({ shops, ...e }) => ({ ...e, shop: shops ? `${shops.name}${shops.town ? `, ${shops.town}` : ""}` : null }),
  );
  return { linked: true, items };
}

/** Null unless an editor is signed in. */
export async function editorDesk(): Promise<EditorDesk | null> {
  if (isSampleMode()) return isVisitor() ? null : sample.editor();
  const { db, isEditor } = await session();
  if (!isEditor) return null;
  const [{ data: submissions }, { data: sales }, { data: listings }, { data: batches }] = await Promise.all([
    db.from("cost_submissions").select("*").eq("status", "new").order("created_at"),
    db.from("sales").select("id, sold_on, price_usd, hull_type, length_ft, year, engine_hours, source_name, verification").order("sold_on", { ascending: false }).limit(25),
    db.from("listings").select("id, description, asking_usd, first_listed_on, status, source, price_events(on_date, asking_usd)").order("first_listed_on", { ascending: false }).limit(25),
    db.from("import_batches").select("id, source_name, filename, row_count, created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  return {
    submissions: (submissions ?? []) as EditorDesk["submissions"],
    sales: (sales ?? []) as EditorDesk["sales"],
    listings: (listings ?? []) as unknown as EditorDesk["listings"],
    batches: (batches ?? []) as EditorDesk["batches"],
  };
}

export type PsixLookup = { hin?: string; on?: string; name?: string; year?: string };

/** Null unless an editor is signed in. */
export async function uscgDesk(lookup: PsixLookup): Promise<{ desk: UscgDesk; results: PsixSummary[] | null; lookupError: string | null } | null> {
  let results: PsixSummary[] | null = null;
  let lookupError: string | null = null;
  const wantsLookup = !!(lookup.hin || lookup.on || lookup.name);
  if (isSampleMode()) {
    if (isVisitor()) return null;
    return { desk: sample.uscg(), results: wantsLookup ? [] : null, lookupError: wantsLookup ? "Sample mode does not call PSIX." : null };
  }
  const { db, isEditor } = await session();
  if (!isEditor) return null;
  if (wantsLookup) {
    try {
      results = (
        await searchVessels({ hin: lookup.hin, officialNumber: lookup.on, name: lookup.name, buildYear: lookup.year ? Number(lookup.year) : undefined })
      ).slice(0, 50);
    } catch (e) {
      lookupError = (e as Error).message;
    }
  }
  const [{ data: vessels }, { data: runs }, { data: hulls }] = await Promise.all([
    db
      .from("uscg_vessels")
      .select("id, official_number, psix_vessel_id, hin, hull_id, match, watch, last_fetched_at, hulls(name)")
      .order("last_fetched_at", { ascending: false, nullsFirst: false })
      .limit(200),
    db.from("uscg_import_runs").select("*").order("started_at", { ascending: false }).limit(10),
    db.from("hulls").select("id, name, year, length_ft").order("name").limit(500),
  ]);
  const ids = (vessels ?? []).map((v) => v.id);
  const [{ data: current }, { data: changes }] = ids.length
    ? await Promise.all([
        db.from("uscg_current").select("*").in("vessel_id", ids),
        db.from("uscg_changes").select("*").in("vessel_id", ids).order("changed_by", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }];
  const values = new Map<string, UscgValue[]>();
  for (const c of (current ?? []) as (UscgValue & { vessel_id: string })[]) values.set(c.vessel_id, [...(values.get(c.vessel_id) ?? []), c]);
  const history = new Map<string, UscgChange[]>();
  for (const c of (changes ?? []) as (UscgChange & { vessel_id: string })[]) history.set(c.vessel_id, [...(history.get(c.vessel_id) ?? []), c]);

  return {
    results,
    lookupError,
    desk: {
      vessels: (vessels ?? []).map((v) => {
        const vals = values.get(v.id) ?? [];
        return {
          id: v.id,
          name: vals.find((c) => c.field === "vessel_name")?.value ?? "(no name on file)",
          watch: v.watch,
          last_fetched_at: v.last_fetched_at,
          psix_vessel_id: v.psix_vessel_id,
          hull_id: v.hull_id,
          match: v.match,
          hullName: (v.hulls as unknown as { name: string } | null)?.name ?? null,
          values: vals,
          changes: history.get(v.id) ?? [],
        };
      }),
      runs: (runs ?? []) as UscgDesk["runs"],
      hulls: (hulls ?? []) as UscgDesk["hulls"],
    },
  };
}


/* ---------- Hull pages: the public Coast Guard register ---------- */

export type RegisterSort = "name" | "year" | "length" | "builder";
export const REGISTER_SORTS: readonly RegisterSort[] = ["name", "year", "length", "builder"];
export const REGISTER_PAGE = 50;

export type RegisterQuery = { q?: string; builder?: string; listed?: boolean; sort?: RegisterSort; page?: number };
export type RegisterRow = {
  official_number: string;
  vessel_name: string | null;
  builder: string | null;
  year_built: number | null;
  length_ft: number | null;
  hailing_port: string | null;
  /** Strong or likely YachtWorld matches. */
  listings: number;
};
export type Register = { rows: RegisterRow[]; total: number; builders: { builder: string; vessels: number }[]; error: string | null };

export type ListingLinkRow = { url: string; match: "strong" | "likely" | "possible"; checked_on: string };
export type HullPage = {
  official_number: string;
  values: { field: UscgField; value: string; source_ref: string; first_seen_at: string; last_seen_at: string }[];
  changes: { field: "vessel_name" | "hailing_port"; old_value: string; new_value: string; changed_by: string; source_ref: string }[];
  listings: ListingLinkRow[];
};

/** Anyone may browse; the database returns only the public fields. */
export async function hullRegister(query: RegisterQuery): Promise<Register> {
  const page = Math.max(1, query.page ?? 1);
  if (isSampleMode()) return sample.register(query, page);
  const db = await supabaseServer();
  const [list, builders] = await Promise.all([
    db.rpc("hull_register", {
      p_query: query.q || null,
      p_builder: query.builder || null,
      p_listed: !!query.listed,
      p_sort: query.sort ?? "name",
      p_limit: REGISTER_PAGE,
      p_offset: (page - 1) * REGISTER_PAGE,
    }),
    db.rpc("hull_register_builders"),
  ]);
  const rows = (list.data ?? []) as (RegisterRow & { total: number })[];
  return {
    rows: rows.map(({ total: _t, ...r }) => ({ ...r, length_ft: r.length_ft == null ? null : Number(r.length_ft) })),
    total: rows.length ? Number(rows[0].total) : 0,
    builders: ((builders.data ?? []) as { builder: string; vessels: number }[]).map((b) => ({ ...b, vessels: Number(b.vessels) })),
    error: list.error?.message ?? builders.error?.message ?? null,
  };
}

/** Null when no vessel has that official number. */
export async function hullPage(officialNumber: string): Promise<HullPage | null> {
  if (isSampleMode()) return sample.hullPage(officialNumber);
  const db = await supabaseServer();
  const [{ data: values }, { data: changes }, { data: listings }] = await Promise.all([
    db.rpc("hull_page", { p_official_number: officialNumber }),
    db.rpc("hull_page_changes", { p_official_number: officialNumber }),
    db.rpc("hull_page_listings", { p_official_number: officialNumber }),
  ]);
  if (!values?.length) return null;
  return {
    official_number: normalizeOfficialNumber(officialNumber) ?? officialNumber,
    values: values as HullPage["values"],
    changes: (changes ?? []) as HullPage["changes"],
    listings: (listings ?? []) as ListingLinkRow[],
  };
}
