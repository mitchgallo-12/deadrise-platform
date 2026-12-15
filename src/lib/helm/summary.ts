import type { EntryDetail } from "./data";

/** The glance figures for one boat, from its service log. */
export function summariseLog(log: EntryDetail[]) {
  const sorted = [...log].sort((a, b) => b.performed_on.localeCompare(a.performed_on));
  return {
    jobs: log.length,
    signed: log.filter((e) => e.status === "signed").length,
    waiting: log.filter((e) => e.status === "awaiting_signature").length,
    spend: log.reduce((s, e) => s + Number(e.cost_usd ?? 0), 0),
    lastOn: sorted[0]?.performed_on ?? null,
    hours: sorted.find((e) => e.engine_hours != null)?.engine_hours ?? null,
    recent: sorted.slice(0, 3),
  };
}
