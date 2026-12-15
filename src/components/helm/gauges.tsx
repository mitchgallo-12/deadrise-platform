// Dials and scales for the helm. Plain SVG and CSS, drawn on the server.

import type { Segment } from "@/lib/helm/data";
import { formatUsd } from "@/lib/valuation";

/** A half-dial: how much of a boat's log the shops have signed. */
export function SignedDial({ signed, jobs }: { signed: number; jobs: number }) {
  const share = jobs ? signed / jobs : 0;
  const r = 34;
  const len = Math.PI * r;
  return (
    <figure className="dial" aria-label={`${signed} of ${jobs} jobs signed by the shop`}>
      <svg viewBox="0 0 84 48" width="84" height="48" aria-hidden>
        <path d={`M 8 42 A ${r} ${r} 0 0 1 76 42`} className="dial-track" />
        <path d={`M 8 42 A ${r} ${r} 0 0 1 76 42`} className="dial-value" strokeDasharray={`${len * share} ${len}`} />
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const a = Math.PI * (1 - t);
          return (
            <line key={t} className="dial-tick" x1={42 + Math.cos(a) * 26} y1={42 - Math.sin(a) * 26} x2={42 + Math.cos(a) * 29} y2={42 - Math.sin(a) * 29} />
          );
        })}
      </svg>
      <figcaption>
        <span className="data">{signed}/{jobs}</span>
        <span className="kicker">signed</span>
      </figcaption>
    </figure>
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
