import Link from "next/link";
import { notFound } from "next/navigation";
import { JOB_CATEGORIES, SHOP_KINDS } from "@/lib/segments";
import { requireUser } from "@/lib/supabase/server";
import { FIELD_LABELS, type UscgField } from "@/lib/uscg/record";
import { formatUsd } from "@/lib/valuation";
import { addEntry, setCostVisible } from "../actions";

type Entry = {
  id: string;
  performed_on: string;
  engine_hours: number | null;
  category: string;
  equipment: string | null;
  job: string;
  parts: string | null;
  cost_usd: number | null;
  status: "owner_logged" | "awaiting_signature" | "signed" | "declined";
  shop_note: string | null;
  cost_visible_to_buyers: boolean;
  shops: { name: string; kind: string; town: string | null } | null;
};

const STATUS: Record<Entry["status"], [string, string]> = {
  signed: ["Signed", "sig"],
  awaiting_signature: ["Waiting for the shop", "sig wait"],
  owner_logged: ["Owner-logged", "sig own"],
  declined: ["Shop declined", "sig no"],
};

export default async function Hull({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const { id } = await params;
  const { msg } = await searchParams;
  const { db } = await requireUser(`/marina/${id}`);

  const [{ data: hull }, { data: entries }, { data: shops }, { data: uscg }] = await Promise.all([
    db.from("hulls").select("*").eq("id", id).maybeSingle(),
    db
      .from("service_entries")
      .select("id, performed_on, engine_hours, category, equipment, job, parts, cost_usd, status, shop_note, cost_visible_to_buyers, shops(name, kind, town)")
      .eq("hull_id", id)
      .order("performed_on", { ascending: false }),
    db.from("shops").select("id, name, kind, town, state").order("name"),
    db.rpc("hull_uscg_record", { p_hull: id }),
  ]);
  const uscgRows = (uscg ?? []) as { field: UscgField; value: string; source_ref: string; last_seen_at: string }[];
  if (!hull) notFound();

  const log = (entries ?? []) as unknown as Entry[];
  const total = log.reduce((s, e) => s + Number(e.cost_usd ?? 0), 0);
  const signed = log.filter((e) => e.status === "signed").length;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const add = addEntry.bind(null, id);

  return (
    <>
      <p><Link href="/marina">The Marina</Link></p>
      <h1 style={{ marginBottom: 4 }}>{hull.name}</h1>
      <p className="soft">
        {hull.length_ft} ft {hull.hull_type}, {hull.year}
        {hull.engine_make ? ` · ${hull.engine_count > 1 ? `${hull.engine_count} × ` : ""}${hull.engine_make} ${hull.engine_model ?? ""}` : ""}
        {hull.equipment?.length ? ` · ${hull.equipment.join(", ")}` : ""}
        {hull.home_port ? ` · ${hull.home_port}` : ""}
      </p>
      {msg && <p className="flash">{msg}</p>}

      <div className="grid" style={{ margin: "20px 0 28px" }}>
        <div><div className="data" style={{ fontSize: 28 }}>{log.length}</div><div className="label">logged jobs</div></div>
        <div><div className="data" style={{ fontSize: 28 }}>{signed} of {log.length}</div><div className="label">signed by the shop</div></div>
        <div><div className="data" style={{ fontSize: 28 }}>{formatUsd(total)}</div><div className="label">logged spend</div></div>
      </div>

      {uscgRows.length > 0 && (
        <>
          <h2>Coast Guard documentation</h2>
          <table style={{ marginBottom: 28 }}>
            <tbody>
              {uscgRows.map((r) => (
                <tr key={`${r.field}-${r.value}`}>
                  <th style={{ width: "28%" }}>{FIELD_LABELS[r.field]}</th>
                  <td className="data">{r.value}</td>
                  <td className="note">{r.source_ref}, last confirmed {r.last_seen_at.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h2>Service log</h2>
      {log.length === 0 ? (
        <p className="empty">Nothing logged yet. Start with the most recent survey or major service.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>Date</th><th>Hours</th><th>Work</th><th>Done by</th><th>Status</th><th>Cost</th></tr></thead>
            <tbody>
              {log.map((e) => (
                <tr key={e.id}>
                  <td className="data">{e.performed_on}</td>
                  <td className="data">{e.engine_hours?.toLocaleString("en-US") ?? "–"}</td>
                  <td>
                    {e.job}
                    {e.parts && <div className="note">Parts: {e.parts}</div>}
                    {e.shop_note && <div className="note">Shop: {e.shop_note}</div>}
                  </td>
                  <td>{e.shops ? `${e.shops.name}${e.shops.town ? `, ${e.shops.town}` : ""}` : "Owner or captain"}</td>
                  <td><span className={STATUS[e.status][1]}>{STATUS[e.status][0]}</span></td>
                  <td className="n">
                    {formatUsd(e.cost_usd)}
                    <form action={setCostVisible.bind(null, id, e.id, !e.cost_visible_to_buyers)}>
                      <button className="ghost" style={{ minHeight: 32, padding: "2px 8px", fontSize: 13 }} type="submit">
                        {e.cost_visible_to_buyers ? "Hide from buyers" : "Show buyers"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ marginTop: 40 }}>Add an entry</h2>
      <form action={add} className="card grid">
        <label>Date<input name="performed_on" type="date" defaultValue={todayStr} required /></label>
        <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
        <label>
          Category
          <select name="category" defaultValue="engine">
            {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>What was worked on<input name="equipment" placeholder="CAT C32, Seakeeper 16" /></label>
        <label style={{ gridColumn: "1 / -1" }}>Work done<textarea name="job" required minLength={3} /></label>
        <label>Parts<input name="parts" /></label>
        <label>Cost, $<input name="cost_usd" inputMode="decimal" /></label>
        <label>Days out of service<input name="days_out_of_service" inputMode="numeric" /></label>
        <label>
          Done by
          <select name="shop_id" defaultValue="none">
            <option value="none">Owner or captain</option>
            {(shops ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}{s.town ? `, ${s.town}` : ""}</option>
            ))}
            <option value="new">A shop not in this list</option>
          </select>
        </label>
        <fieldset style={{ gridColumn: "1 / -1", border: "1px dashed var(--line)", padding: 12 }}>
          <legend className="note">Only if the shop is not in the list</legend>
          <div className="grid">
            <label>Shop name<input name="new_shop_name" /></label>
            <label>
              Kind
              <select name="new_shop_kind" defaultValue="yard">
                {SHOP_KINDS.map((k) => <option key={k}>{k}</option>)}
              </select>
            </label>
            <label>Town<input name="new_shop_town" /></label>
            <label>State<input name="new_shop_state" maxLength={2} placeholder="NC" /></label>
          </div>
        </fieldset>
        <div><button type="submit">Log it</button></div>
        <p className="note" style={{ gridColumn: "1 / -1" }}>
          When you name a shop, the entry waits for that shop to sign it. Once signed it cannot be edited, though you can still choose whether buyers see the cost.
        </p>
      </form>
    </>
  );
}
