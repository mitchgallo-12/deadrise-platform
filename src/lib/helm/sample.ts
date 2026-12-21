// Sample data for running the helm without a database. DEADRISE_SAMPLE=1 shows
// a signed-in owner who is also a shop and an editor; DEADRISE_SAMPLE=visitor
// shows what someone who has not signed in sees.
// Every boat, shop, sale and figure here is invented. Shops are named by role
// and town only, never as real yards.

import { summariseLog } from "./summary";
import type { Suggestion } from "@/lib/listings/suggest";
import type { HullPage, Register, RegisterQuery, RegisterRow, EditorDesk, EntryDetail, HullDetail, HullSummary, Overview, SearchResult, Segment, ShopItem, UscgDesk } from "./data";

export const isSampleMode = () => process.env.DEADRISE_SAMPLE === "1" || process.env.DEADRISE_SAMPLE === "visitor";
export const isVisitor = () => process.env.DEADRISE_SAMPLE === "visitor";

const SEGMENTS: Segment[] = [
  { hull_type: "convertible", band: "46–55 ft", sales_count: 22, p25: 690000, median: 840000, p75: 1020000, confidence: "medium" },
  { hull_type: "convertible", band: "56–65 ft", sales_count: 14, p25: 1450000, median: 1720000, p75: 2050000, confidence: "low" },
  { hull_type: "convertible", band: "66 ft and up", sales_count: 6, p25: 2600000, median: 3100000, p75: 3900000, confidence: "low" },
  { hull_type: "express", band: "35–45 ft", sales_count: 9, p25: 310000, median: 385000, p75: 460000, confidence: "low" },
  { hull_type: "center console", band: "35–45 ft", sales_count: 31, p25: 290000, median: 355000, p75: 420000, confidence: "high" },
  { hull_type: "center console", band: "under 35 ft", sales_count: 3, p25: null, median: null, p75: null, confidence: "insufficient" },
  { hull_type: "walkaround", band: "35–45 ft", sales_count: 2, p25: null, median: null, p75: null, confidence: "insufficient" },
];

const SHOPS = [
  { id: "s1", name: "Engine shop", kind: "engine shop", town: "Morehead City", state: "NC" },
  { id: "s2", name: "Yard", kind: "yard", town: "Wanchese", state: "NC" },
  { id: "s3", name: "Electronics shop", kind: "electronics shop", town: "Beaufort", state: "NC" },
  { id: "s4", name: "Surveyor", kind: "surveyor", town: "Manteo", state: "NC" },
];

const ENTRIES: Record<string, EntryDetail[]> = {
  h1: [
    { id: "e1", performed_on: "2026-11-18", engine_hours: 2140, category: "engine", equipment: "CAT C32", job: "Port and starboard 2,000-hour service, aftercooler cores cleaned and pressure tested", parts: "Aftercooler gaskets, zincs, belts", cost_usd: 18400, status: "awaiting_signature", shop_note: null, cost_visible_to_buyers: true, shop: "Engine shop, Morehead City" },
    { id: "e2", performed_on: "2026-09-02", engine_hours: 2015, category: "stabilizer", equipment: "Seakeeper 16", job: "Annual service, seal kit and bearing inspection", parts: "Seal kit", cost_usd: 3900, status: "signed", shop_note: "WO 4471", cost_visible_to_buyers: true, shop: "Electronics shop, Beaufort" },
    { id: "e3", performed_on: "2026-04-21", engine_hours: 1880, category: "hull and bottom", equipment: null, job: "Haul, bottom paint, running gear polished, cutlass bearings replaced", parts: "Two cutlass bearings", cost_usd: 14250, status: "signed", shop_note: null, cost_visible_to_buyers: false, shop: "Yard, Wanchese" },
    { id: "e4", performed_on: "2026-03-10", engine_hours: 1862, category: "electronics", equipment: "Radar", job: "Open-array radar replaced after a lightning strike", parts: null, cost_usd: 11800, status: "signed", shop_note: null, cost_visible_to_buyers: true, shop: "Electronics shop, Beaufort" },
    { id: "e5", performed_on: "2026-01-14", engine_hours: 1850, category: "other", equipment: null, job: "Fresh-water pump replaced underway, spare carried aboard", parts: "Pump", cost_usd: 420, status: "owner_logged", shop_note: null, cost_visible_to_buyers: true, shop: null },
  ],
  h2: [
    { id: "e6", performed_on: "2026-10-30", engine_hours: 640, category: "survey", equipment: null, job: "Pre-purchase survey and sea trial", parts: null, cost_usd: 2600, status: "signed", shop_note: null, cost_visible_to_buyers: true, shop: "Surveyor, Manteo" },
    { id: "e7", performed_on: "2026-11-25", engine_hours: 655, category: "rigging and canvas", equipment: "Tower", job: "Tower enclosure restitched, new isinglass", parts: null, cost_usd: 3150, status: "awaiting_signature", shop_note: null, cost_visible_to_buyers: true, shop: "Yard, Wanchese" },
  ],
  h3: [
    { id: "e8", performed_on: "2026-06-08", engine_hours: 980, category: "engine", equipment: "Mercury 400", job: "Lower units serviced, impellers replaced", parts: "Impellers, gear oil", cost_usd: 2280, status: "signed", shop_note: null, cost_visible_to_buyers: true, shop: "Engine shop, Morehead City" },
  ],
};

const HULLS = [
  { id: "h1", role: "owner" as const, name: "Marsh Hen", hull_type: "convertible", length_ft: 61, year: 2016, engine_make: "CAT", engine_model: "C32", engine_count: 2, home_port: "Beaufort, NC", equipment: ["Seakeeper 16", "tower"], hin: null, builder_hull_no: "61-07", displacement_lb: 68500, displacement_condition: "half load" as const, displacement_source: "Builder's spec sheet (sample)", builder: "Sample Custom Yachts", brief: "Run to the Gulf Stream out of Beaufort Inlet before dawn, fish four anglers in a head sea, and come home dry. Sleep six for the Big Rock week.", answer: "More flare forward and a finer entry than the yard had drawn before, so she parts a head sea and throws it wide. The bridge sits two inches lower to keep her weight down.", from_last_build: "Hull 61-06 rolled at trolling speed, so 61-07 carries the Seakeeper from the start and a wider chine aft. The cold-moulded bottom and the teak cockpit sole stayed as they were." },
  { id: "h2", role: "owner" as const, name: "Second Wind", hull_type: "express", length_ft: 42, year: 2021, engine_make: "Volvo Penta", engine_model: "IPS 650", engine_count: 2, home_port: "Wrightsville Beach, NC", equipment: [], hin: null, builder_hull_no: null, brief: "A day boat for a family of four on the sounds and the near shoals, quiet enough to talk over at cruising speed." },
  { id: "h3", role: "captain" as const, name: "Gannet", hull_type: "center console", length_ft: 39, year: 2019, engine_make: "Mercury", engine_model: "400", engine_count: 3, home_port: "Hatteras, NC", equipment: [], hin: null, builder_hull_no: null },
];

// Boats other (invented) members have put forward. No builder names, so no
// real yard is implied to have a boat for sale.
const SUGGESTIONS: Suggestion[] = [
  { hull_id: "o1", name: "Tidewater", builder: null, hull_type: "convertible", length_ft: 58, year: 2014, engine_make: "CAT", engine_model: "C32", engine_count: 2, home_port: "Morehead City, NC", status: "for sale", asking_usd: 1650000, note: "Fresh bottom, Seakeeper 16, tower enclosure from 2025.", listed_on: "2026-12-02", like_hull_id: "h1", like_hull_name: "Marsh Hen", same_builder: false, same_type: true, length_diff_pct: 5, year_diff: 2, same_engine: true, score: 9 },
  { hull_id: "o2", name: null, builder: null, hull_type: "express", length_ft: 44, year: 2019, engine_make: "Volvo Penta", engine_model: "IPS 800", engine_count: 2, home_port: "Wrightsville Beach, NC", status: "open to offers", asking_usd: null, note: null, listed_on: "2026-11-20", like_hull_id: "h2", like_hull_name: "Second Wind", same_builder: false, same_type: true, length_diff_pct: 5, year_diff: 2, same_engine: true, score: 9 },
];

function summarise(h: (typeof HULLS)[number], log: EntryDetail[]): HullSummary {
  return { ...h, ...summariseLog(log) };
}

// The Coast Guard register: invented vessels and invented builders, so no
// real yard or boat is implied. Listing links point at no real listing.
const SAMPLE_BUILDERS = ["Sample Boatworks", "Sample Custom Yachts", "Sample Marine (inferred from HIN)", "Sample Yacht Works"];
const NAMES = ["Marsh Hen", "Tidewater", "Shoal Draft", "Gannet", "Low Country", "Ebb Tide", "Pamlico", "Night Heron", "Second Wind", "Oregon Inlet", "Salt Line", "Hatteras Blue"];
const PORTS = ["BEAUFORT, NC", "MANTEO, NC", "MOREHEAD CITY, NC", "WANCHESE, NC", "CHARLESTON, SC", "VIRGINIA BEACH, VA"];
const VESSELS: RegisterRow[] = Array.from({ length: 36 }, (_, i) => ({
  official_number: String(1270000 + i * 137),
  vessel_name: `${NAMES[i % NAMES.length].toUpperCase()}${i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : ""}`,
  builder: SAMPLE_BUILDERS[i % SAMPLE_BUILDERS.length],
  year_built: 1984 + ((i * 7) % 40),
  length_ft: 38 + ((i * 5) % 40),
  hailing_port: PORTS[i % PORTS.length],
  listings: i % 9 === 2 ? 1 : 0,
}));

function registerSummary() {
  const builders = SAMPLE_BUILDERS.map((b) => ({ builder: b, vessels: VESSELS.filter((v) => v.builder === b).length }));
  return { total: VESSELS.length, listed: VESSELS.filter((v) => v.listings).length, builders };
}

export const sample = {
  register(query: RegisterQuery, page: number): Register {
    const q = query.q?.trim().toLowerCase();
    const rows = VESSELS.filter(
      (v) =>
        (!q || v.vessel_name!.toLowerCase().includes(q) || v.official_number === q) &&
        (!query.builder || v.builder === query.builder) &&
        (!query.listed || v.listings > 0),
    ).sort((a, b) =>
      query.sort === "year" ? b.year_built! - a.year_built! : query.sort === "length" ? b.length_ft! - a.length_ft! : query.sort === "builder" ? a.builder!.localeCompare(b.builder!) : a.vessel_name!.localeCompare(b.vessel_name!),
    );
    return { rows: rows.slice((page - 1) * 50, page * 50), total: rows.length, builders: registerSummary().builders, error: null };
  },
  hullPage(on: string): HullPage | null {
    const v = VESSELS.find((x) => x.official_number === on);
    if (!v) return null;
    const seen = { source_ref: "Sample record", first_seen_at: "2026-12-15", last_seen_at: "2026-12-15" };
    return {
      official_number: v.official_number,
      values: [
        { field: "vessel_name", value: v.vessel_name!, ...seen },
        { field: "official_number", value: v.official_number, ...seen },
        { field: "builder", value: v.builder!, ...seen },
        { field: "year_built", value: String(v.year_built), ...seen },
        { field: "length_ft", value: String(v.length_ft), ...seen },
        { field: "breadth_ft", value: String(Math.round(v.length_ft! * 0.3)), ...seen },
        { field: "hull_material", value: "FRP", ...seen },
        { field: "hailing_port", value: v.hailing_port!, ...seen },
        { field: "service_type", value: "Recreational", ...seen },
      ],
      changes: v.official_number === "1270000" ? [{ field: "vessel_name", old_value: "SALT LINE", new_value: v.vessel_name!, changed_by: "2026-12-15", source_ref: "Sample record" }] : [],
      listings: v.listings ? [{ url: "https://www.yachtworld.com/yacht/sample-listing/", match: "strong", checked_on: "2026-12-15" }] : [],
    };
  },
  overview(): Overview {
    if (isVisitor()) {
      return { user: null, isEditor: false, isShop: false, sample: true, hulls: [], segments: SEGMENTS, segmentsError: null, shopWaiting: 0, editor: null, suggestions: [], suggestionsError: null, register: registerSummary() };
    }
    return {
      user: { email: "sample@deadrise.test" },
      isEditor: true,
      isShop: true,
      sample: true,
      hulls: HULLS.map((h) => summarise(h, ENTRIES[h.id] ?? [])),
      segments: SEGMENTS,
      segmentsError: null,
      shopWaiting: 2,
      editor: { submissions: 3, sales: 87, listings: 12, watched: 1 },
      suggestions: SUGGESTIONS,
      suggestionsError: null,
      register: registerSummary(),
    };
  },
  hull(id: string): HullDetail | null {
    const h = HULLS.find((x) => x.id === id);
    if (!h) return null;
    return {
      hull: h,
      entries: ENTRIES[id] ?? [],
      shops: SHOPS,
      isOwner: h.role === "owner",
      offer: id === "h2" ? { status: "open to offers", asking_usd: null, note: "Would part with her for the right number.", show_name: true, created_at: "2026-12-01" } : null,
      inquiries: id === "h2" ? [{ id: "q1", contact: "member@deadrise.test", message: "Is she still on her original IPS pods? Could see her this weekend.", created_at: "2026-12-10T14:00:00Z" }] : [],
      builders: [],
      uscg:
        id === "h1"
          ? [
              { field: "official_number", value: "1270000", source_ref: "Sample record", last_seen_at: "2026-12-08" },
              { field: "hailing_port", value: "BEAUFORT, NC", source_ref: "Sample record", last_seen_at: "2026-12-08" },
              { field: "service_type", value: "Recreational", source_ref: "Sample record", last_seen_at: "2026-12-08" },
            ]
          : [],
    };
  },
  market: (): Segment[] => SEGMENTS,
  search(q: string | null, category: string | null): SearchResult[] {
    const all: SearchResult[] = [
      { equipment: "CAT C32", category: "engine", jobs: 11, cost_p25: 14200, cost_median: 17800, cost_p75: 21900, days_min: 2, days_max: 9, shop_kinds: ["engine shop", "dealer technician"], towns: ["Morehead City", "Beaufort"] },
      { equipment: "Seakeeper 16", category: "stabilizer", jobs: 6, cost_p25: 3400, cost_median: 3900, cost_p75: 4700, days_min: 1, days_max: 3, shop_kinds: ["electronics shop"], towns: ["Beaufort"] },
      { equipment: "Radar", category: "electronics", jobs: 4, cost_p25: 9800, cost_median: 11400, cost_p75: 13100, days_min: 1, days_max: 4, shop_kinds: ["electronics shop"], towns: null },
    ];
    const needle = q?.toLowerCase().trim();
    return all.filter((r) => (!needle || r.equipment.toLowerCase().includes(needle)) && (!category || r.category === category));
  },
  shopQueue(): ShopItem[] {
    return [
      { id: "e1", performed_on: "2026-11-18", engine_hours: 2140, job: ENTRIES.h1[0].job, parts: ENTRIES.h1[0].parts, cost_usd: 18400, shop: "Engine shop, Morehead City" },
      { id: "e7", performed_on: "2026-11-25", engine_hours: 655, job: ENTRIES.h2[1].job, parts: null, cost_usd: 3150, shop: "Yard, Wanchese" },
    ];
  },
  editor(): EditorDesk {
    return {
      submissions: [
        { id: "c1", created_at: "2026-12-12T10:00:00Z", category: "stabilizer", what: "Seakeeper 9 retrofit", boat: "2012 48 ft convertible", cost_usd: 61000, shop_and_town: "Yard, Wanchese", contact_email: null },
        { id: "c2", created_at: "2026-12-13T10:00:00Z", category: "engine", what: "Top-end rebuild, one engine", boat: "2009 54 ft convertible", cost_usd: 38500, shop_and_town: "Engine shop, Morehead City", contact_email: null },
        { id: "c3", created_at: "2026-12-14T10:00:00Z", category: "hull and bottom", what: "Bottom job and shaft work", boat: "2018 39 ft center console", cost_usd: 6900, shop_and_town: null, contact_email: null },
      ],
      sales: [
        { id: "x1", sold_on: "2026-11-30", price_usd: 1690000, hull_type: "convertible", length_ft: 60, year: 2015, engine_hours: 2300, source_name: "Sample broker", verification: "broker_reported" },
        { id: "x2", sold_on: "2026-11-12", price_usd: 372000, hull_type: "center console", length_ft: 39, year: 2020, engine_hours: 610, source_name: "Owner report", verification: "owner_reported" },
      ],
      listings: [
        { id: "l1", description: "61 ft convertible, 2014, twin CAT C32", asking_usd: 1795000, first_listed_on: "2026-08-01", status: "listed", source: "Sample broker", price_events: [{ on_date: "2026-10-15", asking_usd: 1695000 }] },
      ],
      batches: [{ id: "b1", source_name: "Sample broker", filename: "sold.csv", row_count: 40, created_at: "2026-12-01" }],
    };
  },
  uscg(): UscgDesk {
    return {
      vessels: [
        {
          id: "v1", name: "MARSH HEN", watch: true, last_fetched_at: "2026-12-08", psix_vessel_id: 900000, hull_id: "h1", match: "official_number", hullName: "Marsh Hen",
          values: [
            { field: "official_number", value: "1270000", source_ref: "Sample record", first_seen_at: "2026-10-01", last_seen_at: "2026-12-08", sensitive: false },
            { field: "hailing_port", value: "BEAUFORT, NC", source_ref: "Sample record", first_seen_at: "2026-10-01", last_seen_at: "2026-12-08", sensitive: false },
          ],
          changes: [],
        },
      ],
      runs: [],
      hulls: HULLS.map((h) => ({ id: h.id, name: h.name, year: h.year, length_ft: h.length_ft })),
    };
  },
};
