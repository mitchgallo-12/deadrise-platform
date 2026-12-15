import Link from "next/link";
import { VERIFICATIONS } from "@/lib/brokerCsv";
import { HULL_TYPES } from "@/lib/segments";
import { requireEditor } from "@/lib/supabase/server";
import { formatUsd } from "@/lib/valuation";
import { addListing, addPriceChange, addSale, importBrokerFile, reviewSubmission } from "./actions";

export const metadata = { title: "Editor" };

export default async function Editor({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const { db } = await requireEditor();
  const [{ data: subs }, { data: sales }, { data: listings }, { data: batches }] = await Promise.all([
    db.from("cost_submissions").select("*").eq("status", "new").order("created_at"),
    db.from("sales").select("id, sold_on, price_usd, hull_type, length_ft, year, engine_hours, source_name, verification").order("sold_on", { ascending: false }).limit(25),
    db.from("listings").select("id, description, asking_usd, first_listed_on, status, source, price_events(on_date, asking_usd)").order("first_listed_on", { ascending: false }).limit(25),
    db.from("import_batches").select("id, source_name, filename, row_count, created_at").order("created_at", { ascending: false }).limit(10),
  ]);

  return (
    <>
      <h1>Editor</h1>
      {msg && <p className="flash">{msg}</p>}
      <p><Link href="/editor/uscg">USCG vessel records</Link>: look up documented vessels, watch them weekly, link them to Marina hulls.</p>

      <h2>Reader costs waiting ({subs?.length ?? 0})</h2>
      {!subs?.length ? (
        <p className="empty">Nothing new from readers.</p>
      ) : (
        subs.map((s) => (
          <div className="card" key={s.id}>
            <div className="label">{s.category} · {new Date(s.created_at).toLocaleDateString("en-GB")}</div>
            <p style={{ margin: "6px 0" }}><b>{s.what}</b>{s.boat ? `, ${s.boat}` : ""}</p>
            <p className="soft" style={{ margin: 0 }}>
              <span className="data">{formatUsd(s.cost_usd)}</span>
              {s.shop_and_town ? ` · ${s.shop_and_town}` : ""}
              {s.contact_email ? ` · ${s.contact_email}` : ""}
            </p>
            <form action={reviewSubmission} className="row" style={{ marginTop: 10 }}>
              <input type="hidden" name="id" value={s.id} />
              <input name="note" placeholder="Note for the file" style={{ flex: "1 1 240px" }} />
              <button type="submit" name="decision" value="accept">Accept</button>
              <button className="ghost" type="submit" name="decision" value="reject">Reject</button>
            </form>
          </div>
        ))
      )}

      <h2 style={{ marginTop: 40 }}>Import a broker&apos;s spreadsheet</h2>
      <p className="soft" style={{ maxWidth: "66ch" }}>
        Save the sheet as CSV. It needs columns for the sale date, price, length and year; type, builder and engine hours
        are read when present. Common broker headings such as &quot;Close Date&quot;, &quot;Sold Price&quot; and
        &quot;LOA&quot; are recognised. Nothing is imported if a row can&apos;t be read, unless you tick the box.
      </p>
      <form action={importBrokerFile} className="card grid">
        <label>CSV file<input name="file" type="file" accept=".csv,text/csv" required /></label>
        <label>Sent by<input name="source_name" required placeholder="Broker or person" /></label>
        <label>
          Verification
          <select name="verification" defaultValue="broker_reported">
            {VERIFICATIONS.map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}
          </select>
        </label>
        <label className="row" style={{ gridColumn: "1 / -1" }}>
          <input type="checkbox" name="import_anyway" style={{ width: "auto", minHeight: 0 }} /> Import the rows that read cleanly and skip the rest
        </label>
        <div><button type="submit">Import</button></div>
      </form>
      {!!batches?.length && (
        <p className="note">Recent imports: {batches.map((b) => `${b.source_name} (${b.row_count})`).join(", ")}</p>
      )}

      <h2 style={{ marginTop: 40 }}>Record one sale</h2>
      <form action={addSale} className="card grid">
        <label>Sold on<input name="sold_on" type="date" required /></label>
        <label>Price, $<input name="price_usd" inputMode="decimal" required /></label>
        <label>Type<select name="hull_type" defaultValue="convertible">{HULL_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>Length, ft<input name="length_ft" type="number" step="0.1" required /></label>
        <label>Year<input name="year" type="number" required /></label>
        <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
        <label>Builder<input name="builder_name" /></label>
        <label>Source<input name="source_name" required /></label>
        <label>Verification<select name="verification" defaultValue="broker_reported">{VERIFICATIONS.map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}</select></label>
        <div style={{ alignSelf: "end" }}><button type="submit">Record</button></div>
      </form>

      <h3>Latest sales</h3>
      <div className="scroll">
        <table>
          <thead><tr><th>Sold</th><th>Boat</th><th>Hours</th><th>Price</th><th>Source</th></tr></thead>
          <tbody>
            {(sales ?? []).map((s) => (
              <tr key={s.id}>
                <td className="data">{s.sold_on}</td>
                <td>{s.length_ft} ft {s.hull_type}, {s.year}</td>
                <td className="n">{s.engine_hours?.toLocaleString("en-US") ?? "–"}</td>
                <td className="n">{formatUsd(s.price_usd)}</td>
                <td>{s.source_name}<div className="note">{s.verification.replace("_", " ")}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 style={{ marginTop: 40 }}>Listings tracked by hand</h2>
      <form action={addListing} className="card grid">
        <label style={{ gridColumn: "1 / -1" }}>Description<input name="description" required placeholder="61 ft convertible, 2016, twin CAT C32" /></label>
        <label>Type<select name="hull_type" defaultValue="convertible">{HULL_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label>Length, ft<input name="length_ft" type="number" step="0.1" required /></label>
        <label>Year<input name="year" type="number" required /></label>
        <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
        <label>Listed by<input name="source" required /></label>
        <label>Link<input name="url" type="url" /></label>
        <label>First listed<input name="first_listed_on" type="date" required /></label>
        <label>Asking, $<input name="asking_usd" inputMode="decimal" required /></label>
        <div style={{ alignSelf: "end" }}><button type="submit">Add listing</button></div>
      </form>
      {(listings ?? []).map((l) => (
        <div className="card" key={l.id}>
          <div className="label">{l.status} · {l.source} · listed {l.first_listed_on}</div>
          <p style={{ margin: "6px 0" }}>{l.description}</p>
          <p className="data" style={{ margin: 0 }}>
            {formatUsd(l.asking_usd)}
            {(l.price_events ?? []).map((p: { on_date: string; asking_usd: number }) => ` → ${formatUsd(p.asking_usd)} (${p.on_date})`).join("")}
          </p>
          <form action={addPriceChange} className="row" style={{ marginTop: 10 }}>
            <input type="hidden" name="listing_id" value={l.id} />
            <input name="on_date" type="date" required style={{ flex: "0 1 180px" }} aria-label="Date" />
            <input name="asking_usd" placeholder="New asking" required style={{ flex: "0 1 180px" }} aria-label="New asking price" />
            <select name="status" defaultValue="" style={{ flex: "0 1 180px" }} aria-label="Status">
              <option value="">Status unchanged</option>
              <option>listed</option><option>under contract</option><option>sold</option><option>withdrawn</option>
            </select>
            <button className="ghost" type="submit">Record change</button>
          </form>
        </div>
      ))}
    </>
  );
}
