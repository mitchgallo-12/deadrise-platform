import { JOB_CATEGORIES } from "@/lib/segments";
import { requireUser } from "@/lib/supabase/server";
import { formatUsd } from "@/lib/valuation";

export const metadata = { title: "Search the log" };

type Result = {
  equipment: string;
  category: string;
  jobs: number;
  cost_p25: number;
  cost_median: number;
  cost_p75: number;
  days_min: number | null;
  days_max: number | null;
  shop_kinds: string[];
  towns: string[] | null;
};

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
  const { q = "", category = "" } = await searchParams;
  const { db } = await requireUser("/search");
  const cat = (JOB_CATEGORIES as readonly string[]).includes(category) ? category : null;
  const { data, error } = await db.rpc("search_signed_work", { p_query: q.trim() || null, p_category: cat });
  const results = (data ?? []) as Result[];

  return (
    <>
      <h1>Search the log</h1>
      <p className="soft" style={{ maxWidth: "62ch" }}>
        Signed jobs across every member&apos;s boats, by what was worked on. No single boat or owner is shown, and a result
        appears only once three signed jobs stand behind it.
      </p>
      <form className="row" style={{ margin: "16px 0 28px" }}>
        <input name="q" defaultValue={q} placeholder="CAT C32, Seakeeper 16, radar" style={{ flex: "1 1 260px" }} aria-label="Search" />
        <select name="category" defaultValue={cat ?? ""} style={{ flex: "0 1 220px" }} aria-label="Category">
          <option value="">Any category</option>
          {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button type="submit">Search</button>
      </form>
      {error && <p className="flash">{error.message}</p>}
      {results.length === 0 ? (
        <p className="empty">Not enough signed jobs for that yet. The answer fills in as shops sign more work.</p>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>Worked on</th><th>Signed jobs</th><th>Middle half of costs</th><th>Median</th><th>Days out</th><th>Done by</th></tr></thead>
            <tbody>
              {results.map((r) => (
                <tr key={`${r.equipment}-${r.category}`}>
                  <td>{r.equipment}<div className="note">{r.category}</div></td>
                  <td className="n">{r.jobs}</td>
                  <td className="data">{formatUsd(r.cost_p25)} to {formatUsd(r.cost_p75)}</td>
                  <td className="n">{formatUsd(r.cost_median)}</td>
                  <td className="data">{r.days_min != null ? `${r.days_min} to ${r.days_max}` : "–"}</td>
                  <td>{r.shop_kinds.join(", ")}{r.towns?.length ? <div className="note">{r.towns.join(", ")}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
