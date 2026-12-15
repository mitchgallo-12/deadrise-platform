import Link from "next/link";
import { HULL_TYPES } from "@/lib/segments";
import { requireUser } from "@/lib/supabase/server";
import { addHull } from "./actions";

export const metadata = { title: "The Marina" };

type Row = {
  role: "owner" | "captain";
  hulls: { id: string; name: string; hull_type: string; length_ft: number; year: number; engine_make: string | null; engine_model: string | null; home_port: string | null } | null;
};

export default async function Marina({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const { db, user } = await requireUser("/marina");
  const { data } = await db
    .from("hull_members")
    .select("role, hulls(id, name, hull_type, length_ft, year, engine_make, engine_model, home_port)")
    .eq("user_id", user.id)
    .order("created_at");
  const rows = (data ?? []) as unknown as Row[];

  return (
    <>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>The Marina</h1>
        <form action="/auth/signout" method="post">
          <button className="ghost" type="submit">Sign out</button>
        </form>
      </div>
      {msg && <p className="flash">{msg}</p>}

      <h2>Your boats</h2>
      {rows.length === 0 ? (
        <p className="empty">No boats yet. Register the first one below, and its service log starts from there.</p>
      ) : (
        <div className="grid">
          {rows.map(({ role, hulls: h }) =>
            h ? (
              <Link key={h.id} href={`/marina/${h.id}`} className="card" style={{ textDecoration: "none", display: "block" }}>
                <div className="label">{role}</div>
                <h3 style={{ margin: "4px 0" }}>{h.name}</h3>
                <div className="soft">
                  {h.length_ft} ft {h.hull_type}, {h.year}
                  {h.engine_make ? ` · ${h.engine_make} ${h.engine_model ?? ""}` : ""}
                  {h.home_port ? ` · ${h.home_port}` : ""}
                </div>
              </Link>
            ) : null,
          )}
        </div>
      )}

      <h2 style={{ marginTop: 40 }}>Register a boat</h2>
      <form action={addHull} className="card grid">
        <label>Name<input name="name" required maxLength={80} /></label>
        <label>
          Type
          <select name="hull_type" defaultValue="convertible">
            {HULL_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </label>
        <label>Length, ft<input name="length_ft" type="number" step="0.1" min={10} max={300} required /></label>
        <label>Year<input name="year" type="number" min={1900} max={2100} required /></label>
        <label>Engine make<input name="engine_make" placeholder="CAT" /></label>
        <label>Engine model<input name="engine_model" placeholder="C32" /></label>
        <label>Engines<input name="engine_count" type="number" min={0} max={6} defaultValue={2} /></label>
        <label>Equipment, comma separated<input name="equipment" placeholder="Seakeeper 16, tower" /></label>
        <label>HIN<input name="hin" maxLength={20} /></label>
        <label>Builder hull number<input name="builder_hull_no" maxLength={20} /></label>
        <label>Home port<input name="home_port" placeholder="Beaufort, NC" /></label>
        <div style={{ alignSelf: "end" }}><button type="submit">Register</button></div>
      </form>
    </>
  );
}
