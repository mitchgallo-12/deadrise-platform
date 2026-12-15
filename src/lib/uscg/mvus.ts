// Reader for the Merchant Vessels of the United States (MVUS) file: the Coast
// Guard's downloadable list of every vessel with a valid Certificate of
// Documentation, recreational ones included. Published as tab-delimited text,
// fixed-width text, Excel and Access, a few times a year, at
// https://www.dco.uscg.mil/ (search "Merchant Vessels of the United States").
//
// Since June 2017 the file carries no person names or street addresses. It
// still names the managing owner when that is a business. We keep that name
// on the editor desk only, and never read any address or person-name column,
// whatever the file contains.
//
// The column names below are matched loosely, because they have changed
// between releases. Check each new release's ReadMe against them: the import
// prints every column it did not use, and refuses a file with no official
// number column. Use --map "Their Heading=field" to add one by hand.
import { cleanNumber, cleanText, compact, normalizeHin, normalizeOfficialNumber, type UscgField, type UscgRecord } from "./record";

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Headings we recognise, by their bare lowercase form. */
export const MVUS_ALIASES: Record<string, UscgField> = {
  vesselnumber: "official_number",
  officialnumber: "official_number",
  officialno: "official_number",
  documentationnumber: "official_number",
  vesselname: "vessel_name",
  hin: "hin",
  hullidentificationnumber: "hin",
  callsign: "call_sign",
  vesselcallsign: "call_sign",
  builder: "builder",
  buildername: "builder",
  shipbuilder: "builder",
  placebuilt: "place_built",
  hullbuiltplace: "place_built",
  yearbuilt: "year_built",
  hullbuiltyear: "year_built",
  constructioncompletedyear: "year_built",
  hullmaterial: "hull_material",
  registeredlength: "length_ft",
  length: "length_ft",
  lengthinfeet: "length_ft",
  registeredbreadth: "breadth_ft",
  breadth: "breadth_ft",
  registereddepth: "depth_ft",
  depth: "depth_ft",
  grosstonnage: "gross_tons",
  grosstons: "gross_tons",
  nettonnage: "net_tons",
  nettons: "net_tons",
  hailingport: "hailing_port",
  hailingportcity: "hailing_port",
  hailingportstate: "hailing_port",
  servicetype: "service_type",
  vesselservice: "service_type",
  servicesubtype: "service_subtype",
  status: "status",
  managingownername: "managing_owner",
  managingowner: "managing_owner",
  companyname: "managing_owner",
};

/** Columns we never read, even if mapped by hand. */
const NEVER = /address|street|city|zip|postal|phone|email|first|middle|last|suffix|person|birth|ssn|taxid|employerid/;
const isHailing = (k: string) => k.includes("hailing");

export type MvusColumns = { index: number; heading: string; field: UscgField }[];

export function mapColumns(headings: string[], extra: Record<string, UscgField> = {}) {
  const manual = Object.fromEntries(Object.entries(extra).map(([h, f]) => [key(h), f]));
  const used: MvusColumns = [];
  const ignored: string[] = [];
  headings.forEach((heading, index) => {
    const k = key(heading);
    const field = manual[k] ?? MVUS_ALIASES[k];
    if (!field || (NEVER.test(k) && !isHailing(k))) ignored.push(heading);
    else used.push({ index, heading, field });
  });
  if (!used.some((c) => c.field === "official_number")) {
    throw new Error(
      `No official number column found. Headings were: ${headings.join(", ")}. Add one with --map "Heading=official_number".`,
    );
  }
  return { used, ignored };
}

export type MvusFilter = {
  minLength?: number;
  maxLength?: number;
  minYear?: number;
  /** Two-letter states matched against the hailing port, e.g. ["NC", "SC"]. */
  states?: string[];
  /** Builder names, matched as case-insensitive substrings. */
  builders?: string[];
  /** Service types, case-insensitive substrings, e.g. ["recreational"]. */
  services?: string[];
};

/** One tab-delimited line to a record, or null when it fails the filter. */
export function mvusRow(cells: string[], cols: MvusColumns, filter: MvusFilter = {}): UscgRecord | null {
  const raw: Partial<Record<UscgField, string>> = {};
  for (const c of cols) {
    const v = cleanText(cells[c.index]?.replace(/^"|"$/g, ""));
    if (!v) continue;
    // City and state can arrive as two columns: join them.
    raw[c.field] = raw[c.field] && c.field === "hailing_port" ? `${raw[c.field]}, ${v}` : (raw[c.field] ?? v);
  }
  const on = normalizeOfficialNumber(raw.official_number);
  if (!on) return null;

  const length = Number(cleanNumber(raw.length_ft));
  const year = Number(raw.year_built);
  if (filter.minLength && !(length >= filter.minLength)) return null;
  if (filter.maxLength && !(length <= filter.maxLength)) return null;
  if (filter.minYear && !(year >= filter.minYear)) return null;
  if (filter.states?.length) {
    const port = (raw.hailing_port ?? "").toUpperCase();
    if (!filter.states.some((s) => new RegExp(`(^|[^A-Z])${s.toUpperCase()}([^A-Z]|$)`).test(port))) return null;
  }
  if (filter.builders?.length) {
    const b = (raw.builder ?? "").toLowerCase();
    if (!filter.builders.some((x) => b.includes(x.toLowerCase()))) return null;
  }
  if (filter.services?.length) {
    const s = (raw.service_type ?? "").toLowerCase();
    if (!filter.services.some((x) => s.includes(x.toLowerCase()))) return null;
  }

  const hin = normalizeHin(raw.hin);
  return {
    official_number: on,
    hin,
    values: compact({
      ...raw,
      official_number: on,
      hin: hin ?? undefined,
      length_ft: cleanNumber(raw.length_ft) ?? undefined,
      breadth_ft: cleanNumber(raw.breadth_ft) ?? undefined,
      depth_ft: cleanNumber(raw.depth_ft) ?? undefined,
      gross_tons: cleanNumber(raw.gross_tons) ?? undefined,
      net_tons: cleanNumber(raw.net_tons) ?? undefined,
    }),
  };
}
