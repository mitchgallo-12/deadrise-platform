// The shape every USCG source is turned into before it reaches the database.
// Keep FIELDS in step with uscg_fields() in the migration.

export const USCG_FIELDS = [
  "vessel_name",
  "official_number",
  "hin",
  "call_sign",
  "flag",
  "builder",
  "place_built",
  "year_built",
  "hull_material",
  "length_ft",
  "breadth_ft",
  "depth_ft",
  "gross_tons",
  "net_tons",
  "hailing_port",
  "service_type",
  "service_subtype",
  "status",
  "document",
  "managing_owner",
] as const;

export type UscgField = (typeof USCG_FIELDS)[number];
export type UscgSource = "psix" | "mvus";

/** Fields that can name or point to a person: editor desk only. */
export const SENSITIVE_FIELDS: readonly UscgField[] = ["managing_owner"];

export const FIELD_LABELS: Record<UscgField, string> = {
  vessel_name: "Name",
  official_number: "Official number",
  hin: "HIN",
  call_sign: "Call sign",
  flag: "Flag",
  builder: "Builder",
  place_built: "Place built",
  year_built: "Year built",
  hull_material: "Hull material",
  length_ft: "Registered length, ft",
  breadth_ft: "Registered breadth, ft",
  depth_ft: "Registered depth, ft",
  gross_tons: "Gross tons",
  net_tons: "Net tons",
  hailing_port: "Hailing port",
  service_type: "Service",
  service_subtype: "Service detail",
  status: "Status",
  document: "Certificate",
  managing_owner: "Managing owner",
};

export type UscgRecord = {
  official_number?: string | null;
  psix_vessel_id?: number | null;
  hin?: string | null;
  values: Partial<Record<UscgField, string | string[]>>;
};

/** Same rule as normalize_hin() in the database. */
export function normalizeHin(s: string | null | undefined): string | null {
  const v = (s ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return v || null;
}

/**
 * Shaped like a HIN: a three-letter maker's code and 12 characters, or up to
 * 14 with a country prefix. Used where a column can also hold a builder's own
 * hull number ("758"), which is not a HIN.
 */
export const HIN_SHAPE = /^[A-Z]{3}[A-Z0-9]{9,11}$/;

/** Same rule as normalize_official_number() in the database. */
export function normalizeOfficialNumber(s: string | null | undefined): string | null {
  const v = (s ?? "").replace(/[^0-9]/g, "").replace(/^0+/, "");
  return v || null;
}

/** "61.20" -> "61.2", "" -> null. Keeps numbers readable and comparable between imports. */
export function cleanNumber(s: string | null | undefined): string | null {
  const t = (s ?? "").replace(/,/g, "").trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return String(Math.round(n * 10) / 10);
}

/** Collapse whitespace; null when empty. */
export function cleanText(s: string | null | undefined): string | null {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t ? t.slice(0, 500) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "2024-03-01T00:00:00-05:00", "3/1/2024" or "March 1,2024" -> "2024-03-01". */
export function cleanDate(s: string | null | undefined): string | null {
  const m = (s ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const us = (s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const named = (s ?? "").match(/^\s*([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/);
  const month = named ? MONTHS.indexOf(named[1].toLowerCase()) + 1 : 0;
  if (named && month) return `${named[3]}-${String(month).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
  return us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : null;
}

/** Drop empty values so an import never records a blank as a change. */
export function compact(values: UscgRecord["values"]): UscgRecord["values"] {
  const out: UscgRecord["values"] = {};
  for (const [k, v] of Object.entries(values) as [UscgField, string | string[] | null | undefined][]) {
    if (Array.isArray(v)) {
      const list = [...new Set(v.map(cleanText).filter((x): x is string => !!x))];
      if (list.length) out[k] = list;
    } else {
      const t = cleanText(v);
      if (t) out[k] = t;
    }
  }
  return out;
}
