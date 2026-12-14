import { requireUser } from "@/lib/supabase/server";
import { formatUsd } from "@/lib/valuation";
import { signEntry } from "./actions";

export const metadata = { title: "For shops" };

type Pending = {
  id: string;
  performed_on: string;
  engine_hours: number | null;
  job: string;
  parts: string | null;
  cost_usd: number | null;
  shops: { name: string } | null;
};

export default async function Shop({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const { msg } = await searchParams;
  const { db, user } = await requireUser("/shop");
  const { data: mine } = await db.from("shop_members").select("shop_id, shops(name, town)").eq("user_id", user.id);
  const shopIds = (mine ?? []).map((m) => m.shop_id);

  const { data } = shopIds.length
    ? await db
        .from("service_entries")
        .select("id, performed_on, engine_hours, job, parts, cost_usd, shops(name)")
        .in("shop_id", shopIds)
        .eq("status", "awaiting_signature")
        .order("performed_on")
    : { data: [] };
  const pending = (data ?? []) as unknown as Pending[];

  return (
    <>
      <h1>For shops</h1>
      <p className="soft" style={{ maxWidth: "62ch" }}>
        When an owner or captain logs work your shop did, it waits here for you to confirm. A signed entry is what makes the
        record worth something to the next buyer, and it shows your work on every boat you have kept.
      </p>
      {msg && <p className="flash">{msg}</p>}
      {shopIds.length === 0 ? (
        <p className="empty">
          Your account is not linked to a shop yet. Write to the editors with the shop&apos;s name and town and we will link it.
        </p>
      ) : pending.length === 0 ? (
        <p className="empty">Nothing waiting for a signature.</p>
      ) : (
        pending.map((e) => (
          <div className="card" key={e.id}>
            <div className="label">{e.shops?.name} · {e.performed_on}{e.engine_hours != null ? ` · ${e.engine_hours.toLocaleString("en-US")} h` : ""}</div>
            <p style={{ margin: "6px 0" }}>{e.job}</p>
            {e.parts && <p className="note">Parts: {e.parts}</p>}
            <p className="data">{formatUsd(e.cost_usd)}</p>
            <form action={signEntry} className="row">
              <input type="hidden" name="entry_id" value={e.id} />
              <input name="note" placeholder="Optional note, such as a work-order number" style={{ flex: "1 1 260px" }} />
              <button type="submit" name="decision" value="sign">Sign</button>
              <button className="ghost" type="submit" name="decision" value="decline">Decline</button>
            </form>
          </div>
        ))
      )}
    </>
  );
}
