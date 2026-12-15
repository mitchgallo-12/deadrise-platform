// Dials and scales for the helm. Plain SVG and CSS, drawn on the server.

import type { Segment } from "@/lib/helm/data";
import { formatUsd } from "@/lib/valuation";

// A 270° dial face, open at the bottom like a tachometer.
const R = 40;
const SWEEP = 270;
function polar(deg: number, r = R) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
}
const START = -SWEEP / 2;
function arc(fraction: number, r = R) {
  const end = START + SWEEP * Math.max(0, Math.min(1, fraction));
  const [x0, y0] = polar(START, r);
  const [x1, y1] = polar(end, r);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${end - START > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export type Trend = { dir: "up" | "down" | "flat"; text: string };

export function TrendMark({ trend }: { trend: Trend }) {
  const arrow = { up: "▲", down: "▼", flat: "▶" }[trend.dir];
  return (
    <span className={`trend trend-${trend.dir}`}>
      <span aria-hidden>{arrow}</span> {trend.text}
    </span>
  );
}

/**
 * One instrument in the cluster. Given a fraction it is a gauge: a 270° dial
 * whose ring fills and whose needle points at the share. Without one it is a
 * plain count, so it is drawn as a clock face: a full bezel, hour marks and
 * the figure in the middle, with nothing pretending to measure progress.
 */
export function Dial({
  value,
  label,
  fraction,
  tone,
  trend,
  size = "md",
}: {
  value: React.ReactNode;
  label: React.ReactNode;
  fraction?: number;
  tone?: "alert";
  trend?: Trend;
  size?: "sm" | "md";
}) {
  const kind = fraction != null ? "gauge" : "clock";
  return (
    <figure className={`dial dial-${kind} dial-${size}${tone ? ` dial-${tone}` : ""}`}>
      <div className="dial-face">
        {kind === "gauge" ? <GaugeFace fraction={fraction!} /> : <ClockFace />}
        <span className="dial-read">{value}</span>
      </div>
      <figcaption>
        {label}
        {trend && <TrendMark trend={trend} />}
      </figcaption>
    </figure>
  );
}

function GaugeFace({ fraction }: { fraction: number }) {
  const f = Math.max(0, Math.min(1, fraction));
  const ticks = Array.from({ length: 11 }, (_, i) => START + (SWEEP / 10) * i);
  const [nx, ny] = polar(START + SWEEP * f, R - 9);
  return (
    <svg viewBox="0 0 100 92" aria-hidden>
      <path d={arc(1)} className="dial-track" />
      {ticks.map((t, i) => {
        const [x0, y0] = polar(t, R - 7);
        const [x1, y1] = polar(t, R - (i % 5 === 0 ? 13 : 10));
        return <line key={t} className="dial-tick" x1={x0} y1={y0} x2={x1} y2={y1} />;
      })}
      {f > 0 && <path d={arc(f)} className="dial-value" />}
      <line className="dial-needle" x1={50} y1={50} x2={nx} y2={ny} />
      <circle className="dial-hub" cx={50} cy={50} r={2.6} />
    </svg>
  );
}

function ClockFace() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <circle cx={50} cy={50} r={R + 2} className="clock-bezel" />
      <circle cx={50} cy={50} r={R - 3} className="clock-face" />
      {Array.from({ length: 12 }, (_, i) => {
        const quarter = i % 3 === 0;
        const [x0, y0] = polar(i * 30, R - 5);
        const [x1, y1] = polar(i * 30, R - (quarter ? 10 : 8));
        return <line key={i} className={quarter ? "clock-mark clock-mark-q" : "clock-mark"} x1={x0} y1={y0} x2={x1} y2={y1} />;
      })}
      <circle cx={50} cy={50 - R + 1} r={1.8} className="clock-lubber" />
    </svg>
  );
}

/** How much of a boat's log the shops have signed. */
export function SignedDial({ signed, jobs }: { signed: number; jobs: number }) {
  return (
    <div className="signed-dial" aria-label={`${signed} of ${jobs} jobs signed by the shop`}>
      <Dial size="sm" fraction={jobs ? signed / jobs : 0} value={`${signed}/${jobs}`} label="signed" />
    </div>
  );
}

/** Log scale, so a 35 ft console and a 70 ft convertible share one chart. */
export const PRICE_TICKS = [250_000, 500_000, 1_000_000, 2_000_000, 4_000_000];
const LO = Math.log(200_000);
const HI = Math.log(5_000_000);
export const pricePos = (v: number) => `${Math.min(100, Math.max(0, ((Math.log(v) - LO) / (HI - LO)) * 100)).toFixed(2)}%`;

export function tickLabel(v: number) {
  return v >= 1_000_000 ? `$${v / 1_000_000}M` : `$${v / 1000}k`;
}

/** The middle half of sold prices as a bar, the median as a mark across it. */
export function RangeBar({ s }: { s: Segment }) {
  if (s.p25 == null || s.p75 == null || s.median == null) {
    return (
      <div className="range range-empty" aria-label={`${s.sales_count} of 5 sales needed`}>
        <span className="range-pips" aria-hidden>
          {Array.from({ length: 5 }, (_, i) => (
            <i key={i} className={i < s.sales_count ? "on" : ""} />
          ))}
        </span>
      </div>
    );
  }
  return (
    <div className="range" aria-label={`${formatUsd(s.p25)} to ${formatUsd(s.p75)}, median ${formatUsd(s.median)}`}>
      {PRICE_TICKS.map((t) => (
        <i key={t} className="range-grid" style={{ left: pricePos(t) }} aria-hidden />
      ))}
      <span
        className={`range-bar conf-${s.confidence}`}
        style={{ left: pricePos(s.p25), width: `calc(${pricePos(s.p75)} - ${pricePos(s.p25)})` }}
        aria-hidden
      />
      <span className="range-median" style={{ left: pricePos(s.median) }} aria-hidden />
    </div>
  );
}

export function RangeAxis() {
  return (
    <div className="range-axis" aria-hidden>
      <div className="range-axis-scale">
        {PRICE_TICKS.map((t) => (
          <span key={t} style={{ left: pricePos(t) }}>
            {tickLabel(t)}
          </span>
        ))}
      </div>
    </div>
  );
}

export const CONFIDENCE: Record<Segment["confidence"], string> = {
  insufficient: "Not enough sales yet",
  low: "Low",
  medium: "Medium",
  high: "High",
};

export function StatusLight({ status }: { status: "owner_logged" | "awaiting_signature" | "signed" | "declined" }) {
  const label = { signed: "Signed", awaiting_signature: "Waiting for the shop", owner_logged: "Owner-logged", declined: "Shop declined" }[status];
  return (
    <span className={`light light-${status}`}>
      <i aria-hidden />
      {label}
    </span>
  );
}
