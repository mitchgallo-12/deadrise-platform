const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "2026-11-18" to "18 Nov 2026". */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(d.getTime()) ? iso : DAY.format(d);
}

export const fmtHours = (h: number | null | undefined) => (h == null ? "–" : h.toLocaleString("en-US"));

export function hullSpec(h: {
  length_ft: number;
  hull_type: string;
  year: number;
  engine_make: string | null;
  engine_model: string | null;
  engine_count: number;
  home_port: string | null;
}): string {
  const engine = h.engine_make ? `${h.engine_count > 1 ? `${h.engine_count} × ` : ""}${h.engine_make} ${h.engine_model ?? ""}`.trim() : null;
  return [`${h.length_ft} ft ${h.hull_type}, ${h.year}`, engine, h.home_port].filter(Boolean).join(" · ");
}

export const today = () => new Date().toISOString().slice(0, 10);
