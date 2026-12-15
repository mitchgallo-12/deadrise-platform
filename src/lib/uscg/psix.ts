// Client for the Coast Guard's PSIX web service (Port State Information
// Exchange), the public, weekly-refreshed snapshot of MISLE vessel data.
//
// Service: https://cgmix.uscg.mil/xml/PSIXData.asmx (SOAP 1.1). No key is
// needed and no rate limit is published, so we hold ourselves to one request
// a second and identify the client plainly.
//
// What PSIX gives: name, official number, HIN, call sign, flag, service type,
// status, year built, registered dimensions, tonnage and the certificates of
// documentation with their issue and expiry dates. What it does not give:
// owners, addresses, builder, hailing port or any history. See README.
import { XMLParser } from "fast-xml-parser";
import { cleanDate, cleanNumber, cleanText, compact, normalizeHin, normalizeOfficialNumber, type UscgRecord } from "./record";

export const PSIX_URL = process.env.USCG_PSIX_URL || "https://cgmix.uscg.mil/xml/PSIXData.asmx";
const NS = "https://cgmix.uscg.mil";
const USER_AGENT = "DeadrisePlatform/0.1 (vessel documentation lookup)";
const MIN_INTERVAL_MS = Number(process.env.USCG_PSIX_MIN_INTERVAL_MS ?? 1000);

export type PsixOp =
  | "getVesselSummaryXMLString"
  | "getVesselParticularsXMLString"
  | "getVesselDimensionsXMLString"
  | "getVesselTonnageXMLString"
  | "getVesselDocumentsXMLString";

export type PsixRow = Record<string, string>;

export type PsixSearch = {
  vesselId?: number;
  name?: string;
  callSign?: string;
  /** The service calls the official (documentation) number "VIN". */
  officialNumber?: string;
  hin?: string;
  flag?: string;
  service?: string;
  buildYear?: number;
};

const xmlEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A SOAP 1.1 request. Undefined parameters are left out; an empty string is
 * sent as an empty element. The difference matters: see summaryParams().
 */
export function soapEnvelope(op: PsixOp, params: Record<string, string | number | undefined>): string {
  const body = Object.entries(params)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `<${k}>${xmlEscape(String(v))}</${k}>`)
    .join("");
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">` +
    `<soap:Body><${op} xmlns="${NS}">${body}</${op}></soap:Body></soap:Envelope>`
  );
}

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false, // keep HINs and official numbers as written
  trimValues: true,
});

/**
 * The XMLString operations return a .NET DataSet serialised as text inside
 * the SOAP result: <NewDataSet><Table>...</Table><Table>...</Table></NewDataSet>.
 * Returns one plain object per record, whatever the record element is called.
 */
export function parsePsixResponse(op: PsixOp, xml: string): PsixRow[] {
  const doc = parser.parse(xml);
  const fault = doc?.Envelope?.Body?.Fault;
  if (fault) throw new PsixError(`PSIX ${op} fault: ${cleanText(String(fault.faultstring ?? "unknown"))}`);
  const result = doc?.Envelope?.Body?.[`${op}Response`]?.[`${op}Result`];
  if (result === undefined || result === null || result === "") return [];

  // Usually escaped XML text; sometimes already parsed into elements.
  const inner = typeof result === "string" ? parser.parse(result) : result;
  const root = inner && typeof inner === "object" ? (Object.values(inner).find((v) => v && typeof v === "object") ?? inner) : null;
  if (!root || typeof root !== "object") return [];

  const rows: PsixRow[] = [];
  for (const value of Object.values(root as Record<string, unknown>)) {
    for (const rec of Array.isArray(value) ? value : [value]) {
      if (!rec || typeof rec !== "object") continue;
      const row: PsixRow = {};
      for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
        if (v !== null && typeof v !== "object") row[k] = String(v);
      }
      if (Object.keys(row).length) rows.push(row);
    }
  }
  return rows;
}

/** An answer that retrying will not change: a SOAP fault or a 4xx. */
class PsixError extends Error {}

let lastCall = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function callPsix(
  op: PsixOp,
  params: Record<string, string | number | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<PsixRow[]> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = lastCall + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      const res = await fetchImpl(PSIX_URL, {
        method: "POST",
        headers: {
          "Content-Type": "text/xml; charset=utf-8",
          SOAPAction: `"${NS}/${op}"`,
          "User-Agent": USER_AGENT,
        },
        body: soapEnvelope(op, params),
        signal: AbortSignal.timeout(30_000),
      });
      const text = await res.text();
      if (res.status >= 500 && !text.includes("Fault")) throw new Error(`PSIX ${op} returned HTTP ${res.status}`);
      if (!res.ok && !text.includes("Fault")) throw new PsixError(`PSIX ${op} returned HTTP ${res.status}`);
      return parsePsixResponse(op, text);
    } catch (e) {
      lastError = e;
      if (e instanceof PsixError) throw e;
      await sleep(2000 * 2 ** attempt);
    }
  }
  throw lastError;
}

/** PSIX text, without its filler: "N/A" means empty, and some names end in " *". */
export function psixText(s: string | null | undefined): string | null {
  const t = cleanText((s ?? "").replace(/\s+\*\s*$/, ""));
  return t && !/^n\/a$/i.test(t) ? t : null;
}

/** A build year; PSIX writes 0 when it has none. */
const psixYear = (s: string | null | undefined) => {
  const t = psixText(s);
  return t && Number(t) > 0 ? t : null;
};

/**
 * The HIN. PSIX puts it in HIN for some vessels and in ManufacturerHullNumber
 * for others. The second can also hold a builder's own number ("758"), so it
 * only counts when it is shaped like a HIN: a three-letter maker's code and
 * 12 characters, or up to 14 with a country prefix.
 */
export function psixHin(r: PsixRow): string | null {
  const hin = normalizeHin(psixText(r.HIN));
  if (hin) return hin;
  const hull = normalizeHin(psixText(r.ManufacturerHullNumber));
  return hull && /^[A-Z]{3}[A-Z0-9]{9,11}$/.test(hull) ? hull : null;
}

/**
 * Parameters for getVesselSummaryXMLString. All eight are always sent, blank
 * when unused: if the text ones are missing the service answers HTTP 200 with
 * no result at all, which looks the same as finding nothing.
 */
function summaryParams(q: PsixSearch): Record<string, string | number> {
  return {
    VesselID: q.vesselId ?? "",
    VesselName: q.name?.trim() ?? "",
    CallSign: q.callSign?.trim() ?? "",
    VIN: normalizeOfficialNumber(q.officialNumber) ?? "",
    HIN: normalizeHin(q.hin) ?? "",
    Flag: q.flag ?? "",
    Service: q.service ?? "",
    BuildYear: q.buildYear ?? "",
  };
}

export type PsixSummary = {
  vesselId: number;
  name: string | null;
  identification: string | null;
  hin: string | null;
  callSign: string | null;
  status: string | null;
  serviceType: string | null;
  flag: string | null;
  yearBuilt: string | null;
};

export function toSummary(r: PsixRow): PsixSummary | null {
  const id = Number(r.VesselId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    vesselId: id,
    name: psixText(r.VesselName),
    identification: psixText(r.Identification),
    hin: psixHin(r),
    callSign: psixText(r.VesselCallSign),
    status: psixText(r.StatusLookupName),
    serviceType: psixText(r.ServiceType),
    flag: psixText(r.CountryLookupName),
    yearBuilt: psixYear(r.ConstructionCompletedYear),
  };
}

export async function searchVessels(q: PsixSearch, fetchImpl?: typeof fetch): Promise<PsixSummary[]> {
  const params = summaryParams(q);
  // Nothing usable to search on (say, an official number with no digits).
  if (Object.values(params).every((v) => v === "")) return [];
  const rows = await callPsix("getVesselSummaryXMLString", params, fetchImpl);
  const found = rows.map(toSummary).filter((s): s is PsixSummary => !!s);
  if (!params.VIN) return found;
  // PSIX also returns numbers that only contain the one asked for. Letters
  // rule a row out: "GA1234567PK" is a state number, not 1234567.
  return found.filter(
    (f) => /^\d+$/.test(f.identification ?? "") && normalizeOfficialNumber(f.identification) === params.VIN,
  );
}

/**
 * The hull's measurements. PSIX lists one row per measurement type, in no
 * useful order, and some describe only the deckhouse. Breadth and depth come
 * from the hull row ("Hull(Overall) ..." or, on older records,
 * "Pre-1990/Other"); length from the "Length" row, else the hull row.
 */
function hullDimensions(rows: PsixRow[]) {
  const row = (kind: RegExp) => rows.find((r) => kind.test(r.DimensionTypeLookupName ?? ""));
  const hull = row(/^hull/i) ?? row(/^pre-1990/i);
  return {
    length: cleanNumber(row(/^length$/i)?.LengthInFeet) ?? cleanNumber(hull?.LengthInFeet),
    breadth: cleanNumber(hull?.BreadthInFeet),
    depth: cleanNumber(hull?.DepthInFeet),
  };
}

/**
 * Gross and net tonnage. PSIX has no row that says gross or net: it lists the
 * Simplified or Regulatory tonnage twice, as "Long Ton" and "Short Ton".
 * Those are not two units for one weight. A weight is a bigger number in short
 * tons, and in every vessel checked the short figure is the smaller or equal one; for simplified
 * measurement it is about 0.8 of the long one, which is the rule for net from
 * gross (46 CFR 69 subpart E). So we read Long Ton as gross and Short Ton as
 * net. This is inferred from the data, not documented by the service. Other
 * rows, such as Dead Weight, are not registered tonnage and are left out.
 */
function registeredTonnage(rows: PsixRow[]) {
  const registered = rows.filter((r) => /^(simplified|regulatory)/i.test(r.TonnageTypeLookupName ?? ""));
  const tons = (unit: RegExp) => cleanNumber(registered.find((r) => unit.test(r.UnitOfMeasureLookupName ?? ""))?.MeasureOfWeight);
  return { gross: tons(/^long ton$/i), net: tons(/^short ton$/i) };
}

export function documentLine(r: PsixRow): string | null {
  const parts = [
    psixText(r.TypeLookupName),
    psixText(r.Number) && `no. ${psixText(r.Number)}`,
    psixText(r.OrganizationAbbr) && `by ${psixText(r.OrganizationAbbr)}`,
    cleanDate(r.IssueDtTm) && `issued ${cleanDate(r.IssueDtTm)}`,
    cleanDate(r.ExpiredDtTm) && `expires ${cleanDate(r.ExpiredDtTm)}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

/** Turn the PSIX answers for one vessel into a record for uscg_ingest(). */
export function psixRecord(
  summary: PsixRow,
  particulars: PsixRow | undefined,
  dimensions: PsixRow[],
  tonnage: PsixRow[],
  documents: PsixRow[],
): UscgRecord {
  const idType = particulars?.IdentificationTypeLookupName ?? "";
  // "Identification" is the official number for documented vessels; for
  // others it can be an IMO or state number, so only trust it when labelled.
  const officialNumber =
    /official/i.test(idType) ? normalizeOfficialNumber(particulars?.VIN || summary.Identification) : null;
  const dim = hullDimensions(dimensions);
  const tons = registeredTonnage(tonnage);
  const hin = psixHin(summary);
  const text = (k: string) => psixText(summary[k]) ?? psixText(particulars?.[k]) ?? undefined;

  return {
    psix_vessel_id: Number(summary.VesselId),
    official_number: officialNumber,
    hin,
    values: compact({
      vessel_name: text("VesselName"),
      official_number: officialNumber ?? undefined,
      hin: hin ?? undefined,
      call_sign: text("VesselCallSign"),
      flag: text("CountryLookupName"),
      year_built: psixYear(summary.ConstructionCompletedYear) ?? psixYear(particulars?.ConstructionCompletedYear) ?? undefined,
      service_type: text("ServiceType"),
      service_subtype: psixText(particulars?.ServiceSubType) ?? undefined,
      status: text("StatusLookupName"),
      length_ft: dim.length ?? undefined,
      breadth_ft: dim.breadth ?? undefined,
      depth_ft: dim.depth ?? undefined,
      gross_tons: tons.gross ?? undefined,
      net_tons: tons.net ?? undefined,
      document: documents.map(documentLine).filter((d): d is string => !!d),
    }),
  };
}

/** Everything PSIX holds on one vessel: five calls, about five seconds. */
export async function fetchVessel(vesselId: number, fetchImpl?: typeof fetch): Promise<UscgRecord | null> {
  const [summary] = await callPsix("getVesselSummaryXMLString", summaryParams({ vesselId }), fetchImpl);
  if (!summary) return null;
  const [particulars] = await callPsix("getVesselParticularsXMLString", { VesselID: vesselId }, fetchImpl);
  const dimensions = await callPsix("getVesselDimensionsXMLString", { VesselID: vesselId }, fetchImpl);
  const tonnage = await callPsix("getVesselTonnageXMLString", { VesselID: vesselId }, fetchImpl);
  const documents = await callPsix("getVesselDocumentsXMLString", { VesselID: vesselId }, fetchImpl);
  return psixRecord(summary, particulars, dimensions, tonnage, documents);
}
