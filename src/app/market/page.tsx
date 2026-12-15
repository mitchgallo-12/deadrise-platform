import { supabaseServer } from "@/lib/supabase/server";
import { formatUsd } from "@/lib/valuation";

export const metadata = { title: "Market" };
export const dynamic = "force-dynamic";

type Segment = {
  hull_type: string;
  band: string;
  sales_count: number;
  p25: number | null;
  median: number | null;
  p75: number | null;
  confidence: "insufficient" | "low" | "medium" | "high";
};

const CONFIDENCE: Record<Segment["confidence"], string> = {
  insufficient: "Not enough sales yet",
  low: "Low",
  medium: "Medium",
  high: "High",
};

export default async function Market() {
  const db = await supabaseServer();
  const { data, error } = await db.rpc("market_segments", { p_months: 24 });
  const segs = (data ?? []) as Segment[];

  return (
    <>
      <h1>Market</h1>
      <p className="soft" style={{ maxWidth: "64ch" }}>
        Sold prices over the last 24 months, grouped by type and length. The range is the middle half of sales, rounded to
        the nearest thousand dollars, and a segment shows no range until five sales stand behind it. Sold figures come from
        brokers who share them with us and from owners who report their own. Estimates, not advice.
      </p>
      {error && <p className="flash">{error.message}</p>}
      {segs.length === 0 ? (
        <p className="empty">No sales recorded yet.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>Type</th><th>Length</th><th>Typical range</th><th>Median</th><th>Sales</th><th>Confidence</th></tr></thead>
            <tbody>
              {segs.map((s) => (
                <tr key={`${s.hull_type}-${s.band}`}>
                  <td>{s.hull_type}</td>
                  <td>{s.band}</td>
                  <td className="data">{s.p25 != null ? `${formatUsd(s.p25)} to ${formatUsd(s.p75)}` : "–"}</td>
                  <td className="n">{formatUsd(s.median)}</td>
                  <td className="n">{s.sales_count}</td>
                  <td>{CONFIDENCE[s.confidence]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
