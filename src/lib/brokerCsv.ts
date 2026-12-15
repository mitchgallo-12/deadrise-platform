// Reads a sold-boats spreadsheet from a broker (saved as CSV) into rows for
// public.sales. Brokers use their own column names and number formats, so
// headers are matched loosely and money, dates and lengths are cleaned up.
// Rows that cannot be read are returned as errors with their line number,
// and nothing is guessed.
import Papa from "papaparse";
import { z } from "zod";
import { HULL_TYPES, type HullType } from "./segments";

export const VERIFICATIONS = ["broker_document", "broker_reported", "owner_reported", "editor_estimate"] as const;
export type Verification = (typeof VERIFICATIONS)[number];

export interface SaleRow {
  sold_on: string; // YYYY-MM-DD
  price_usd: number;
  length_ft: number;
  year: number;
  hull_type: HullType;
  builder_name: string | null;
  engine_hours: number | null;
  verification: Verification;
}

export interface ParseResult {
  rows: SaleRow[];
  errors: { line: number; message: string }[];
  unknownColumns: string[];
}

// Accepted header spellings for each field, compared after lower-casing and
// stripping everything but letters and digits.
const HEADERS: Record<keyof SaleRow, string[]> = {
  sold_on: ["soldon", "solddate", "datesold", "closedate", "closingdate", "date"],
  price_usd: ["price", "soldprice", "saleprice", "priceusd", "soldfor", "closingprice"],
  length_ft: ["length", "lengthft", "loa", "loaft", "size"],
  year: ["year", "modelyear", "built", "yearbuilt"],
  hull_type: ["type", "hulltype", "style", "boattype"],
  builder_name: ["builder", "make", "manufacturer", "yard"],
  engine_hours: ["hours", "enginehours", "engine hours", "hrs"],
  verification: ["verification", "verified", "source type"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function mapHeaders(headers: string[]) {
  const map = new Map<string, keyof SaleRow>();
  const unknown: string[] = [];
  for (const h of headers) {
    const n = norm(h);
    const field = (Object.keys(HEADERS) as (keyof SaleRow)[]).find((f) => HEADERS[f].map(norm).includes(n));
    if (field && ![...map.values()].includes(field)) map.set(h, field);
    else if (h.trim()) unknown.push(h);
  }
  return { map, unknown };
}

/** "$1,240,000", "1.24M", "1240k" -> 1240000 */
export function parseMoney(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/[$,\s]/g, "").replace(/usd$/, "");
  const m = s.match(/^(\d+(?:\.\d+)?)(m|mm|k)?$/);
  if (!m) return null;
  const mult = m[2] === "k" ? 1_000 : m[2] ? 1_000_000 : 1;
  return Math.round(Number(m[1]) * mult);
}

/** "2026-10-14", "10/14/2026", "10/14/26" -> "2026-10-14" */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: number, mo: number, d: number;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/))) {
    [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 100) y += 2000;
  } else {
    return null;
  }
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "61", "61'", "61 ft", "61' 4\"" -> 61 or 61.3 */
export function parseLength(raw: string): number | null {
  const m = raw.trim().match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)?\s*(?:(\d{1,2})\s*(?:"|in))?$/i);
  if (!m) return null;
  const ft = Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0);
  return Math.round(ft * 10) / 10;
}

export function parseHullType(raw: string): HullType | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (/convert|sportfish|sf\b/.test(s)) return "convertible";
  if (/express|open/.test(s)) return "express";
  if (/center ?console|cc\b/.test(s)) return "center console";
  if (/walk ?around/.test(s)) return "walkaround";
  return (HULL_TYPES as readonly string[]).includes(s) ? (s as HullType) : null;
}

const rowSchema = z.object({
  sold_on: z.string(),
  price_usd: z.number().positive().max(200_000_000),
  length_ft: z.number().min(10).max(300),
  year: z.number().int().min(1900).max(2100),
  hull_type: z.enum(HULL_TYPES),
  builder_name: z.string().nullable(),
  engine_hours: z.number().int().min(0).max(100_000).nullable(),
  verification: z.enum(VERIFICATIONS),
});

export function parseBrokerCsv(text: string, defaultVerification: Verification = "broker_reported"): ParseResult {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: "greedy",
  });
  const headers = parsed.meta.fields ?? [];
  const { map, unknown } = mapHeaders(headers);
  const errors: ParseResult["errors"] = [];
  const rows: SaleRow[] = [];

  const required: (keyof SaleRow)[] = ["sold_on", "price_usd", "length_ft", "year"];
  const present = new Set(map.values());
  const missing = required.filter((f) => !present.has(f));
  if (missing.length) {
    return {
      rows: [],
      errors: [{ line: 1, message: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` }],
      unknownColumns: unknown,
    };
  }

  parsed.data.forEach((raw, i) => {
    const line = i + 2; // header is line 1
    const get = (f: keyof SaleRow) => {
      for (const [h, field] of map) if (field === f) return (raw[h] ?? "").trim();
      return "";
    };
    const problems: string[] = [];

    const sold_on = parseDate(get("sold_on"));
    if (!sold_on) problems.push(`date "${get("sold_on")}" not understood`);
    const price = parseMoney(get("price_usd"));
    if (price == null) problems.push(`price "${get("price_usd")}" not understood`);
    const length = parseLength(get("length_ft"));
    if (length == null) problems.push(`length "${get("length_ft")}" not understood`);
    const year = Number(get("year"));
    if (!Number.isInteger(year)) problems.push(`year "${get("year")}" not understood`);
    const typeRaw = get("hull_type");
    const hull_type = typeRaw ? parseHullType(typeRaw) : "convertible";
    if (!hull_type) problems.push(`type "${typeRaw}" not understood`);
    const hoursRaw = get("engine_hours").replace(/[,\s]/g, "");
    const engine_hours = hoursRaw ? Number(hoursRaw) : null;
    if (hoursRaw && !Number.isInteger(engine_hours)) problems.push(`hours "${get("engine_hours")}" not understood`);
    const vRaw = norm(get("verification"));
    const verification = (VERIFICATIONS.find((v) => norm(v) === vRaw) ?? defaultVerification) as Verification;

    if (problems.length) {
      errors.push({ line, message: problems.join("; ") });
      return;
    }
    const candidate = {
      sold_on: sold_on!,
      price_usd: price!,
      length_ft: length!,
      year,
      hull_type: hull_type!,
      builder_name: get("builder_name") || null,
      engine_hours,
      verification,
    };
    const check = rowSchema.safeParse(candidate);
    if (!check.success) {
      errors.push({
        line,
        message: check.error.issues.map((iss) => `${iss.path.join(".")}: ${iss.message}`).join("; "),
      });
      return;
    }
    rows.push(check.data);
  });

  return { rows, errors, unknownColumns: unknown };
}
