// Reader for the Merchant Vessels of the United States (MVUS) file: the Coast
// Guard's downloadable list of documented vessels, recreational ones included.
// Published a few times a year at https://www.dco.uscg.mil/ (search "Merchant
// Vessels of the United States"). Despite the name, the file also lists
// vessels whose certificate has expired or is pending.
//
// Two layouts are read:
//  - a heading row followed by tab-delimited lines (older releases), matched
//    by column name, below;
//  - the "vesdoc...Rtab" download (December 2026 and later): no heading row,
//    quoted comma-separated values, 78 columns in a fixed order. See
//    VESDOC_COLUMNS. detectMvusLayout() tells the two apart.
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
import { cleanNumber, cleanText, compact, HIN_SHAPE, normalizeHin, normalizeOfficialNumber, type UscgField, type UscgRecord } from "./record";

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

/**
 * The headerless "vesdoc" layout, 0-based, from the release ReadMe and checked
 * against the December 2026 file. Where two columns feed one field, the first
 * with a value wins (HIN before the manufacturer's hull number, hull builder
 * before completion builder); city and state are joined. Every owner address
 * and person column (55 onward, apart from hull material) is left unread.
 */
export const VESDOC_COLUMN_COUNT = 78;
export const VESDOC_PSIX_ID_INDEX = 0; // VesselID: the same id PSIX uses
export const VESDOC_COLUMNS: MvusColumns = [
  { index: 1, heading: "Vessel Name", field: "vessel_name" },
  { index: 2, heading: "Call Sign", field: "call_sign" },
  { index: 3, heading: "Vessel Number", field: "official_number" },
  { index: 6, heading: "HIN", field: "hin" },
  { index: 5, heading: "Manufacturer Hull Number", field: "hin" },
  { index: 7, heading: "Service Type", field: "service_type" },
  { index: 8, heading: "Flag", field: "flag" },
  { index: 10, heading: "Gross Tons", field: "gross_tons" },
  { index: 11, heading: "Net Tons", field: "net_tons" },
  { index: 12, heading: "Registered Length", field: "length_ft" },
  { index: 13, heading: "Registered Breadth", field: "breadth_ft" },
  { index: 14, heading: "Registered Depth", field: "depth_ft" },
  { index: 23, heading: "Hailing Port City", field: "hailing_port" },
  { index: 24, heading: "Hailing Port State", field: "hailing_port" },
  { index: 41, heading: "Hull Builder", field: "builder" },
  { index: 42, heading: "Completion Builder", field: "builder" },
  { index: 43, heading: "Year Built", field: "year_built" },
  { index: 48, heading: "Hull Build City", field: "place_built" },
  { index: 49, heading: "Hull Build State", field: "place_built" },
  { index: 53, heading: "Managing Owner (organization)", field: "managing_owner" },
  { index: 71, heading: "Hull Material", field: "hull_material" },
];

export type MvusLayout = { kind: "headings"; delimiter: string } | { kind: "vesdoc"; delimiter: string };

/**
 * One record of delimited text, with "quoted" cells that may hold the
 * delimiter, doubled quotes or line breaks. Returns null when a quote is still
 * open, meaning the record continues on the next line.
 */
export function splitRecord(text: string, delimiter: string): string[] | null {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cur += ch;
      else if (text[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === delimiter) {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (quoted) return null;
  cells.push(cur);
  return cells;
}

/** Which layout a file is in, from its first line. */
export function detectMvusLayout(firstLine: string): MvusLayout {
  const delimiter = firstLine.includes("\t") ? "\t" : ",";
  const cells = splitRecord(firstLine, delimiter) ?? [];
  if (delimiter === "," && /^\d+$/.test(cells[0] ?? "")) {
    if (cells.length !== VESDOC_COLUMN_COUNT) {
      throw new Error(
        `This looks like the headerless vesdoc layout, but its first line has ${cells.length} columns, not ${VESDOC_COLUMN_COUNT}. ` +
          "The layout has changed: check the release ReadMe and update VESDOC_COLUMNS in src/lib/uscg/mvus.ts.",
      );
    }
    return { kind: "vesdoc", delimiter };
  }
  return { kind: "headings", delimiter };
}

/** A vesdoc line to a record (with its PSIX id), or null when it fails the filter. */
export function vesdocRow(cells: string[], filter: MvusFilter = {}): UscgRecord | null {
  const rec = mvusRow(cells, VESDOC_COLUMNS, filter);
  if (!rec) return null;
  const id = Number(cells[VESDOC_PSIX_ID_INDEX]);
  return Number.isInteger(id) && id > 0 ? { psix_vessel_id: id, ...rec } : rec;
}

/** Placeholders the Coast Guard writes where it has no value. */
const FILLER = /^(unknown|unspecified|n\/?a|none|-+|0)$/i;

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

/** One line, split into cells, to a record, or null when it fails the filter. */
export function mvusRow(cells: string[], cols: MvusColumns, filter: MvusFilter = {}): UscgRecord | null {
  const raw: Partial<Record<UscgField, string>> = {};
  for (const c of cols) {
    const v = cleanText(cells[c.index]?.replace(/^"|"$/g, ""));
    if (!v || FILLER.test(v)) continue;
    // A manufacturer's hull number only stands in for the HIN when it is shaped like one.
    if (c.field === "hin" && /manufacturer/i.test(c.heading) && !HIN_SHAPE.test(normalizeHin(v) ?? "")) continue;
    // City and state can arrive as two columns: join them.
    const joins = (c.field === "hailing_port" || c.field === "place_built") && /state/i.test(c.heading);
    raw[c.field] = raw[c.field] && joins ? `${raw[c.field]}, ${v}` : (raw[c.field] ?? v);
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
