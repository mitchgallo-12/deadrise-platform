// Value ranges, confidence labels and the engine-hours ladder, computed from
// sold boats. The database publishes the same ranges through
// public.market_segments(); these functions serve the editor's tools and the
// hours ladder, which needs a regression the database does not run.

export type Confidence = "insufficient" | "low" | "medium" | "high";

/** Keep in step with public.confidence_for() in the migration. */
export function confidenceFor(count: number): Confidence {
  if (count < 5) return "insufficient";
  if (count < 15) return "low";
  if (count < 30) return "medium";
  return "high";
}

/** Linear-interpolated percentile, matching Postgres percentile_cont. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) throw new Error("percentile of an empty list");
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export interface ValueRange {
  count: number;
  confidence: Confidence;
  p25: number | null;
  median: number | null;
  p75: number | null;
}

const toThousand = (n: number) => Math.round(n / 1000) * 1000;

/** The middle half of sold prices, withheld below five sales. */
export function valueRange(prices: number[]): ValueRange {
  const clean = prices.filter((p) => Number.isFinite(p) && p > 0).sort((a, b) => a - b);
  const confidence = confidenceFor(clean.length);
  if (confidence === "insufficient") {
    return { count: clean.length, confidence, p25: null, median: null, p75: null };
  }
  return {
    count: clean.length,
    confidence,
    p25: toThousand(percentile(clean, 0.25)),
    median: toThousand(percentile(clean, 0.5)),
    p75: toThousand(percentile(clean, 0.75)),
  };
}

export interface HoursSale {
  engineHours: number;
  price: number;
}

export interface HoursLadder {
  count: number;
  /** Change in value for each additional 1,000 engine hours, in dollars. */
  per1000Hours: number;
  rungs: { hours: number; value: number }[];
}

/**
 * Least-squares line of price against engine hours, read off at the given
 * rungs. Needs at least eight sales with hours recorded; returns null below
 * that, or when every sale has the same hours.
 */
export function hoursLadder(
  sales: HoursSale[],
  rungs: number[] = [500, 1000, 1500, 2000, 2500, 3000],
): HoursLadder | null {
  const pts = sales.filter((s) => Number.isFinite(s.engineHours) && s.engineHours >= 0 && s.price > 0);
  if (pts.length < 8) return null;
  const n = pts.length;
  const mx = pts.reduce((a, s) => a + s.engineHours, 0) / n;
  const my = pts.reduce((a, s) => a + s.price, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (const s of pts) {
    sxx += (s.engineHours - mx) ** 2;
    sxy += (s.engineHours - mx) * (s.price - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  return {
    count: n,
    per1000Hours: toThousand(slope * 1000),
    rungs: rungs.map((h) => ({ hours: h, value: toThousand(intercept + slope * h) })),
  };
}

export function formatUsd(n: number | string | null | undefined): string {
  if (n == null || n === "") return "–";
  const v = Number(n);
  if (!Number.isFinite(v)) return "–";
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  return `$${Math.round(v).toLocaleString("en-US")}`;
}
