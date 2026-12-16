// YachtWorld listings an editor matched to Coast Guard hulls by hand, read
// from the editor's spreadsheet and written out as SQL for hull_listing_links.
//
// Only three columns are read: the official number, the listing address and
// how sure the match is. The asking price, location and every other column in
// the spreadsheet are ignored, so they never reach the database.
import Papa from "papaparse";

export const LISTING_MATCHES = ["strong", "likely", "possible"] as const;
export type ListingMatch = (typeof LISTING_MATCHES)[number];
export type ListingLink = { official_number: string; url: string; match: ListingMatch };

const LISTING_URL = /^https:\/\/www\.yachtworld\.com\/yacht\/[A-Za-z0-9._~/-]+$/;

/** Same rule as normalize_official_number() in the database. */
export function normalizeOfficialNumber(s: string | null | undefined): string | null {
  const digits = (s ?? "").replace(/[^0-9]/g, "").replace(/^0+/, "");
  return digits || null;
}

/**
 * Rows with an official number, a YachtWorld listing address and a match of
 * strong, likely or possible. Anything else is skipped and counted.
 */
export function parseListingMatches(csv: string): { links: ListingLink[]; skipped: number } {
  const { data } = Papa.parse<Record<string, string>>(csv.trim(), { header: true, skipEmptyLines: true });
  const links: ListingLink[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const row of data) {
    const on = normalizeOfficialNumber(row.official_number);
    const url = (row.listing_url ?? "").trim();
    const match = (row.match ?? "").trim().toLowerCase() as ListingMatch;
    const key = `${on}|${url}`;
    if (!on || !LISTING_URL.test(url) || !LISTING_MATCHES.includes(match) || seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    links.push({ official_number: on, url, match });
  }
  return { links, skipped };
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** An idempotent insert; a link already there keeps its match and gets the new checked date. */
export function listingLinksSql(links: ListingLink[], checkedOn: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkedOn)) throw new Error(`Checked date must be YYYY-MM-DD, not ${checkedOn}`);
  if (!links.length) return "-- No listing links.\n";
  const rows = links.map((l) => `  (${lit(l.official_number)}, ${lit(l.url)}, ${lit(l.match)}, ${lit(checkedOn)})`);
  return [
    "insert into public.hull_listing_links (official_number, url, match, checked_on) values",
    rows.join(",\n"),
    "on conflict (official_number, url) do update set checked_on = greatest(public.hull_listing_links.checked_on, excluded.checked_on);",
    "",
  ].join("\n");
}
