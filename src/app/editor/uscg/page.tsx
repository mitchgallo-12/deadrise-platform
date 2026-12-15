import Link from "next/link";
import { requireEditor } from "@/lib/supabase/server";
import { searchVessels, type PsixSummary } from "@/lib/uscg/psix";
import { FIELD_LABELS, type UscgField } from "@/lib/uscg/record";
import { linkHull, setWatch, trackPsixVessel } from "./actions";

export const metadata = { title: "USCG records" };

type Current = {
  vessel_id: string;
  field: UscgField;
  value: string;
  source: string;
  source_ref: string;
  first_seen_at: string;
  last_seen_at: string;
  sensitive: boolean;
};
type Change = {
  vessel_id: string;
  field: UscgField;
  old_value: string;
  new_value: string;
  changed_by: string;
  source_ref: string;
};

const day = (s: string | null) => (s ? s.slice(0, 10) : "–");
const SUMMARY_FIELDS: UscgField[] = [
  "official_number", "hin", "builder", "year_built", "length_ft", "hailing_port", "service_type", "status", "managing_owner",
];

export default async function UscgDesk({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; hin?: string; on?: string; name?: string; year?: string }>;
}) {
  const sp = await searchParams;
  const { db } = await requireEditor();

  let results: PsixSummary[] | null = null;
  let lookupError: string | null = null;
  if (sp.hin || sp.on || sp.name) {
    try {
      results = (
        await searchVessels({ hin: sp.hin, officialNumber: sp.on, name: sp.name, buildYear: sp.year ? Number(sp.year) : undefined })
      ).slice(0, 50);
    } catch (e) {
      lookupError = (e as Error).message;
    }
  }

  const [{ data: vessels }, { data: runs }, { data: hulls }] = await Promise.all([
    db
      .from("uscg_vessels")
      .select("id, official_number, psix_vessel_id, hin, hull_id, match, watch, last_fetched_at, hulls(name)")
      .order("last_fetched_at", { ascending: false, nullsFirst: false })
      .limit(200),
    db.from("uscg_import_runs").select("*").order("started_at", { ascending: false }).limit(10),
    db.from("hulls").select("id, name, year, length_ft").order("name").limit(500),
  ]);
  const ids = (vessels ?? []).map((v) => v.id);
  const [{ data: current }, { data: changes }] = ids.length
    ? await Promise.all([
        db.from("uscg_current").select("*").in("vessel_id", ids),
        db.from("uscg_changes").select("*").in("vessel_id", ids).order("changed_by", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }];

  const byVessel = new Map<string, Current[]>();
  for (const c of (current ?? []) as Current[]) byVessel.set(c.vessel_id, [...(byVessel.get(c.vessel_id) ?? []), c]);
  const changesBy = new Map<string, Change[]>();
  for (const c of (changes ?? []) as Change[]) changesBy.set(c.vessel_id, [...(changesBy.get(c.vessel_id) ?? []), c]);

  return (
    <>
      <p><Link href="/editor">Editor</Link></p>
      <h1>USCG vessel records</h1>
      {sp.msg && <p className="flash">{sp.msg}</p>}
      <p className="soft" style={{ maxWidth: "66ch" }}>
        Public Coast Guard documentation data for documented vessels. Every value shows where it came from and when it was
        last confirmed. A change between imports, such as a new name, hailing port or managing owner, is kept as history.
        Managing owners stay on this desk: they are never shown to members or the public.
      </p>

      <h2>Look up a vessel in PSIX</h2>
      <form method="get" className="card grid">
        <label>HIN<input name="hin" defaultValue={sp.hin} /></label>
        <label>Official number<input name="on" defaultValue={sp.on} inputMode="numeric" /></label>
        <label>Name<input name="name" defaultValue={sp.name} /></label>
        <label>Year built<input name="year" defaultValue={sp.year} type="number" /></label>
        <div style={{ alignSelf: "end" }}><button type="submit">Search</button></div>
      </form>
      {lookupError && <p className="flash">PSIX did not answer: {lookupError}</p>}
      {results && (
        results.length === 0 ? (
          <p className="empty">PSIX has no vessel matching that. Only documented vessels are there; state-registered boats are not.</p>
        ) : (
          <div className="scroll">
            <table>
              <thead><tr><th>Name</th><th>Number</th><th>HIN</th><th>Built</th><th>Service</th><th>Status</th><th /></tr></thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.vesselId}>
                    <td>{r.name}</td>
                    <td className="data">{r.identification ?? "–"}</td>
                    <td className="data">{r.hin ?? "–"}</td>
                    <td className="n">{r.yearBuilt ?? "–"}</td>
                    <td>{r.serviceType ?? "–"}</td>
                    <td>{r.status ?? "–"}</td>
                    <td>
                      <form action={trackPsixVessel}>
                        <input type="hidden" name="vessel_id" value={r.vesselId} />
                        <button className="ghost" type="submit">Import and watch</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      <h2 style={{ marginTop: 40 }}>Known vessels ({vessels?.length ?? 0})</h2>
      <p className="note">
        Bulk imports from the MVUS file and the weekly refresh run from the command line and GitHub Actions; see the README.
      </p>
      {!vessels?.length && <p className="empty">No vessels yet. Look one up above, or import an MVUS file.</p>}
      {(vessels ?? []).map((v) => {
        const vals = byVessel.get(v.id) ?? [];
        const get = (f: UscgField) => vals.filter((c) => c.field === f);
        const name = get("vessel_name")[0]?.value ?? "(no name on file)";
        const hull = v.hulls as unknown as { name: string } | null;
        return (
          <div className="card" key={v.id}>
            <div className="label">
              {v.watch ? "watched" : "not watched"} · last fetched {day(v.last_fetched_at)}
              {v.psix_vessel_id ? ` · PSIX ${v.psix_vessel_id}` : ""}
            </div>
            <h3 style={{ margin: "6px 0" }}>{name}</h3>
            <table>
              <tbody>
                {SUMMARY_FIELDS.flatMap((f) =>
                  get(f).map((c) => (
                    <tr key={`${f}-${c.value}`}>
                      <th style={{ width: "28%" }}>{FIELD_LABELS[f]}{c.sensitive ? " (editors only)" : ""}</th>
                      <td className="data">{c.value}</td>
                      <td className="note">{c.source_ref}, seen {day(c.first_seen_at)} to {day(c.last_seen_at)}</td>
                    </tr>
                  )),
                )}
                {get("document").map((c) => (
                  <tr key={`doc-${c.value}`}>
                    <th>{FIELD_LABELS.document}</th>
                    <td className="data">{c.value}</td>
                    <td className="note">{c.source_ref}, seen {day(c.last_seen_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!!changesBy.get(v.id)?.length && (
              <>
                <div className="label" style={{ marginTop: 10 }}>History</div>
                <ul className="note">
                  {changesBy.get(v.id)!.map((c, i) => (
                    <li key={i}>
                      {day(c.changed_by)}: {FIELD_LABELS[c.field]} {c.old_value} → {c.new_value} ({c.source_ref})
                    </li>
                  ))}
                </ul>
              </>
            )}
            <div className="row" style={{ marginTop: 10 }}>
              <form action={linkHull} className="row">
                <input type="hidden" name="id" value={v.id} />
                <select name="hull_id" defaultValue={v.hull_id ?? ""} aria-label="Hull in the Marina">
                  <option value="">Not linked to a Marina hull</option>
                  {(hulls ?? []).map((h) => (
                    <option key={h.id} value={h.id}>{h.name}, {h.year}, {h.length_ft} ft</option>
                  ))}
                </select>
                <button className="ghost" type="submit">Save link</button>
              </form>
              {v.match && <span className="note">matched by {v.match.replace("_", " ")}{hull ? ` to ${hull.name}` : ""}</span>}
              <form action={setWatch} className="row">
                <input type="hidden" name="id" value={v.id} />
                <input type="hidden" name="watch" value={v.watch ? "off" : "on"} />
                <button className="ghost" type="submit">{v.watch ? "Stop watching" : "Watch weekly"}</button>
              </form>
            </div>
          </div>
        );
      })}

      <h2 style={{ marginTop: 40 }}>Recent imports</h2>
      <div className="scroll">
        <table>
          <thead><tr><th>Started</th><th>Source</th><th>By</th><th>What</th><th>Vessels</th><th>Changed</th><th>Linked</th><th>Result</th></tr></thead>
          <tbody>
            {(runs ?? []).map((r) => (
              <tr key={r.id}>
                <td className="data">{day(r.started_at)}</td>
                <td>{r.source.toUpperCase()}</td>
                <td>{r.triggered_by}</td>
                <td>{r.description}</td>
                <td className="n">{r.vessels_seen}</td>
                <td className="n">{r.values_changed}</td>
                <td className="n">{r.hulls_linked}</td>
                <td>{r.error ?? (r.finished_at ? "done" : "running")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
