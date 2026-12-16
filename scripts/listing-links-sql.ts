// Turn the editor's YachtWorld-to-Coast-Guard match spreadsheet into SQL for
// hull_listing_links. Reads only the official number, listing address and
// match columns; prices and locations in the sheet are never written out.
//
//   npm run listing-links -- ./yachtworld-hull-matches-2026-12-15.csv --checked 2026-12-15 > out.sql
//
// Paste the output into the Supabase SQL editor, or save it as a migration.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { listingLinksSql, parseListingMatches } from "../src/lib/listings/matches";

const { positionals, values } = parseArgs({ allowPositionals: true, options: { checked: { type: "string" } } });
const [file] = positionals;
if (!file || !values.checked) {
  console.error("Usage: npm run listing-links -- <matches.csv> --checked YYYY-MM-DD");
  process.exit(1);
}
const { links, skipped } = parseListingMatches(readFileSync(file, "utf8"));
process.stdout.write(listingLinksSql(links, values.checked));
console.error(`${links.length} links written, ${skipped} rows skipped (no official number, not a listing address, or a repeat).`);
