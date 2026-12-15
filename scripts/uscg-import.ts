// USCG import from the command line, and the weekly scheduled refresh.
//
//   npm run uscg -- refresh
//       Re-fetch every watched vessel from PSIX. This is what the weekly
//       GitHub Action runs.
//   npm run uscg -- psix --hin "JBY61012K516"
//   npm run uscg -- psix --official-number 1234567
//   npm run uscg -- psix --name "SECOND WIND" [--year 2016]
//       Look a vessel up in PSIX and import what is found (25 at most).
//   npm run uscg -- mvus ./vesdocDec26Rtab.txt --release 2026-12 --state NC,SC,VA \
//       --min-length 35 --max-length 95 [--builder "Jarrett Bay,Scarborough"] \
//       [--service recreational] [--map "Their Heading=field"] [--dry-run]
//       Import the documented vessels in an MVUS file (unzipped) that pass the
//       filters. Reads both the headerless vesdoc layout and the older
//       tab-delimited one with a heading row; --map only applies to the latter.
//
// Needs NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.
// The service role key bypasses row-level security: keep it out of the
// browser and out of the repository.
import { createReadStream } from "node:fs";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { finishRun, ingest, startRun, type Trigger } from "../src/lib/uscg/ingest";
import { detectMvusLayout, mapColumns, mvusRow, splitRecord, VESDOC_COLUMNS, vesdocRow, type MvusFilter, type MvusLayout } from "../src/lib/uscg/mvus";
import { fetchVessel, searchVessels } from "../src/lib/uscg/psix";
import { USCG_FIELDS, type UscgField } from "../src/lib/uscg/record";

const { positionals, values: opt } = parseArgs({
  allowPositionals: true,
  options: {
    hin: { type: "string" },
    "official-number": { type: "string" },
    name: { type: "string" },
    year: { type: "string" },
    release: { type: "string" },
    state: { type: "string" },
    "min-length": { type: "string" },
    "max-length": { type: "string" },
    "min-year": { type: "string" },
    builder: { type: "string" },
    service: { type: "string" },
    map: { type: "string", multiple: true },
    "dry-run": { type: "boolean" },
    trigger: { type: "string" },
  },
});

const list = (s?: string) => (s ? s.split(",").map((x) => x.trim()).filter(Boolean) : undefined);
const num = (s?: string) => (s ? Number(s) : undefined);
const trigger: Trigger = opt.trigger === "schedule" ? "schedule" : "script";

function client(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url, key, { auth: { persistSession: false } });
}

async function refresh(db: SupabaseClient) {
  const { data: vessels, error } = await db
    .from("uscg_vessels")
    .select("id, psix_vessel_id, official_number, hin")
    .eq("watch", true)
    .order("last_fetched_at", { ascending: true, nullsFirst: true });
  if (error) throw error;
  const run = await startRun(db, "psix", trigger, `Weekly refresh of ${vessels.length} watched vessels`);
  let failures = 0;
  try {
    for (const v of vessels) {
      try {
        let id = v.psix_vessel_id as number | null;
        if (!id) {
          const found = await searchVessels(v.official_number ? { officialNumber: v.official_number } : { hin: v.hin });
          if (found.length !== 1) {
            console.log(`  ${v.official_number ?? v.hin}: ${found.length} PSIX matches, skipped`);
            continue;
          }
          id = found[0].vesselId;
        }
        const rec = await fetchVessel(id);
        if (!rec) {
          console.log(`  PSIX ${id}: not found`);
          continue;
        }
        await ingest(db, run, "psix", `PSIX VesselID ${id}`, new Date(), rec);
        console.log(`  PSIX ${id}: ${rec.values.vessel_name ?? "(no name)"}`);
      } catch (e) {
        failures++;
        console.error(`  ${v.official_number ?? v.psix_vessel_id ?? v.hin}: ${(e as Error).message}`);
      }
    }
    await finishRun(db, run, failures ? `${failures} vessels failed; see the job log` : undefined);
  } catch (e) {
    await finishRun(db, run, e);
    throw e;
  }
}

async function psix(db: SupabaseClient) {
  const q = {
    hin: opt.hin,
    officialNumber: opt["official-number"],
    name: opt.name,
    buildYear: num(opt.year),
  };
  if (!q.hin && !q.officialNumber && !q.name) throw new Error("Give --hin, --official-number or --name.");
  const all = await searchVessels(q);
  const found = all.slice(0, 25);
  console.log(`${all.length} PSIX matches${all.length > found.length ? `, using the first ${found.length}` : ""}`);
  if (opt["dry-run"] || !found.length) {
    for (const f of found) console.log(`  ${f.vesselId}  ${f.name}  ${f.identification ?? ""}  ${f.hin ?? ""}  ${f.yearBuilt ?? ""}`);
    return;
  }
  const run = await startRun(db, "psix", trigger, `PSIX lookup ${JSON.stringify(q)}`);
  try {
    for (const f of found) {
      const rec = await fetchVessel(f.vesselId);
      if (rec) await ingest(db, run, "psix", `PSIX VesselID ${f.vesselId}`, new Date(), rec);
      console.log(`  ${f.vesselId}  ${f.name}`);
    }
    await finishRun(db, run);
  } catch (e) {
    await finishRun(db, run, e);
    throw e;
  }
}

async function mvus(db: SupabaseClient | null, file: string) {
  if (!opt.release) throw new Error('Give --release, the MVUS release date, e.g. --release 2026-05. It is the provenance on every value.');
  const extra: Record<string, UscgField> = {};
  for (const m of opt.map ?? []) {
    const [h, f] = m.split("=");
    if (!USCG_FIELDS.includes(f as UscgField)) throw new Error(`--map: ${f} is not one of ${USCG_FIELDS.join(", ")}`);
    extra[h] = f as UscgField;
  }
  const filter: MvusFilter = {
    states: list(opt.state),
    minLength: num(opt["min-length"]),
    maxLength: num(opt["max-length"]),
    minYear: num(opt["min-year"]),
    builders: list(opt.builder),
    services: list(opt.service),
  };
  const sourceRef = `MVUS release ${opt.release} (${basename(file)})`;
  const fetchedAt = /^\d{4}-\d{2}(-\d{2})?$/.test(opt.release) ? new Date(`${opt.release.length === 7 ? `${opt.release}-01` : opt.release}T12:00:00Z`) : new Date();

  const lines = createInterface({ input: createReadStream(file, "latin1"), crlfDelay: Infinity });
  let layout: MvusLayout | null = null;
  let cols: ReturnType<typeof mapColumns>["used"] | null = null;
  let run: string | null = null;
  let read = 0;
  let kept = 0;
  let pending = "";
  try {
    for await (const line of lines) {
      // A quoted cell can run over a line break: keep reading until it closes.
      const text = pending ? `${pending}\n${line}` : line;
      if (!text.trim()) continue;
      if (!layout) {
        layout = detectMvusLayout(text);
        console.log(layout.kind === "vesdoc" ? "Layout: vesdoc (no heading row, quoted commas, fixed column order)" : "Layout: heading row");
      }
      const cells = splitRecord(text, layout.delimiter);
      if (!cells) {
        pending = text;
        continue;
      }
      pending = "";
      if (!cols) {
        if (layout.kind === "vesdoc") {
          cols = VESDOC_COLUMNS;
          console.log(`Using: ${cols.map((c) => `${c.index + 1} ${c.heading} -> ${c.field}`).join(", ")}`);
          console.log("Not read: every other column, owner addresses and person names included");
        } else {
          const m = mapColumns(cells, extra);
          cols = m.used;
          console.log(`Using: ${m.used.map((c) => `${c.heading} -> ${c.field}`).join(", ")}`);
          console.log(`Not read: ${m.ignored.join(", ") || "none"}`);
        }
        if (db && !opt["dry-run"]) run = await startRun(db, "mvus", trigger, `${sourceRef}, filter ${JSON.stringify(filter)}`);
        if (layout.kind === "headings") continue;
      }
      read++;
      const rec = layout.kind === "vesdoc" ? vesdocRow(cells, filter) : mvusRow(cells, cols, filter);
      if (!rec) continue;
      kept++;
      if (run && db) await ingest(db, run, "mvus", sourceRef, fetchedAt, rec);
      else if (kept <= 20) console.log(`  ${rec.official_number}  ${rec.values.vessel_name ?? ""}  ${rec.values.builder ?? ""}  ${rec.values.hailing_port ?? ""}`);
    }
    if (pending) throw new Error("The file ends inside a quoted cell: it may be cut short.");
    console.log(`${read} vessels in the file, ${kept} passed the filter${run ? " and were imported" : " (dry run, nothing written)"}.`);
    if (run && db) await finishRun(db, run);
  } catch (e) {
    if (run && db) await finishRun(db, run, e);
    throw e;
  }
}

async function main() {
  const [cmd, file] = positionals;
  if (cmd === "refresh") return refresh(client());
  if (cmd === "psix") return psix(opt["dry-run"] ? (null as unknown as SupabaseClient) : client());
  if (cmd === "mvus" && file) return mvus(opt["dry-run"] ? null : client(), file);
  console.error("Usage: npm run uscg -- refresh | psix --hin X | mvus <file> --release YYYY-MM [filters]. See the top of scripts/uscg-import.ts.");
  process.exit(2);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
