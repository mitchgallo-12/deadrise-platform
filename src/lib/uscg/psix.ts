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

/** A SOAP 1.1 request. Parameters left out are not sent, so the service uses its defaults. */
export function soapEnvelope(op: PsixOp, params: Record<string, string | number | undefined>): string {
  const body = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== "")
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
  const id = Number(r.VesselID);
  if (!Number.isInteger(id) || id <= 0) return null;
  return {
    vesselId: id,
    name: cleanText(r.VesselName),
    identification: cleanText(r.Identification),
    hin: cleanText(r.HIN),
    callSign: cleanText(r.VesselCallSign),
    status: cleanText(r.StatusLookupName),
    serviceType: cleanText(r.ServiceType),
    flag: cleanText(r.CountryLookupName),
    yearBuilt: cleanText(r.ConstructionCompletedYear),
  };
}

export async function searchVessels(q: PsixSearch, fetchImpl?: typeof fetch): Promise<PsixSummary[]> {
  const rows = await callPsix(
    "getVesselSummaryXMLString",
    {
      VesselID: q.vesselId,
      VesselName: q.name?.trim(),
      CallSign: q.callSign?.trim(),
      VIN: q.officialNumber ? normalizeOfficialNumber(q.officialNumber) ?? undefined : undefined,
      HIN: q.hin ? normalizeHin(q.hin) ?? undefined : undefined,
      Flag: q.flag,
      Service: q.service,
      BuildYear: q.buildYear,
    },
    fetchImpl,
  );
  return rows.map(toSummary).filter((s): s is PsixSummary => !!s);
}

/** Pick a dimension row: registered measurements first, as on the certificate. */
function pickDimension(rows: PsixRow[]): PsixRow | undefined {
  return rows.find((r) => /regist/i.test(r.DimensionTypeLookupName ?? "")) ?? rows[0];
}

export function documentLine(r: PsixRow): string | null {
  const parts = [
    cleanText(r.TypeLookupName),
    cleanText(r.Number) && `no. ${cleanText(r.Number)}`,
    cleanText(r.OrganizationAbbr) && `by ${cleanText(r.OrganizationAbbr)}`,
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
  const dim = pickDimension(dimensions);
  const tons = (kind: RegExp) => tonnage.find((t) => kind.test(t.TonnageTypeLookupName ?? ""))?.MeasureOfWeight;

  return {
    psix_vessel_id: Number(summary.VesselID),
    official_number: officialNumber,
    hin: normalizeHin(summary.HIN),
    values: compact({
      vessel_name: summary.VesselName ?? particulars?.VesselName,
      official_number: officialNumber ?? undefined,
      hin: normalizeHin(summary.HIN) ?? undefined,
      call_sign: summary.VesselCallSign ?? particulars?.VesselCallSign,
      flag: summary.CountryLookupName ?? particulars?.CountryLookupName,
      year_built: summary.ConstructionCompletedYear ?? particulars?.ConstructionCompletedYear,
      service_type: summary.ServiceType ?? particulars?.ServiceType,
      service_subtype: particulars?.ServiceSubType,
      status: summary.StatusLookupName ?? particulars?.StatusLookupName,
      length_ft: cleanNumber(dim?.LengthInFeet) ?? undefined,
      breadth_ft: cleanNumber(dim?.BreadthInFeet) ?? undefined,
      depth_ft: cleanNumber(dim?.DepthInFeet) ?? undefined,
      gross_tons: cleanNumber(tons(/gross/i)) ?? undefined,
      net_tons: cleanNumber(tons(/net/i)) ?? undefined,
      document: documents.map(documentLine).filter((d): d is string => !!d),
    }),
  };
}

/** Everything PSIX holds on one vessel: five calls, about five seconds. */
export async function fetchVessel(vesselId: number, fetchImpl?: typeof fetch): Promise<UscgRecord | null> {
  const [summary] = await callPsix("getVesselSummaryXMLString", { VesselID: vesselId }, fetchImpl);
  if (!summary) return null;
  const [particulars] = await callPsix("getVesselParticularsXMLString", { VesselID: vesselId }, fetchImpl);
  const dimensions = await callPsix("getVesselDimensionsXMLString", { VesselID: vesselId }, fetchImpl);
  const tonnage = await callPsix("getVesselTonnageXMLString", { VesselID: vesselId }, fetchImpl);
  const documents = await callPsix("getVesselDocumentsXMLString", { VesselID: vesselId }, fetchImpl);
  return psixRecord(summary, particulars, dimensions, tonnage, documents);
}
