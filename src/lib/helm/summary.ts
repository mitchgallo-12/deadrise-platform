import type { EntryDetail } from "./data";

const DAY = 86_400_000;
const isoDaysAgo = (days: number, now: Date) => new Date(now.getTime() - days * DAY).toISOString().slice(0, 10);

/** The glance figures for one boat, from its service log. */
export function summariseLog(log: EntryDetail[], now = new Date()) {
  const sorted = [...log].sort((a, b) => b.performed_on.localeCompare(a.performed_on));
  const withHours = sorted.filter((e) => e.engine_hours != null);
  const [latest, previous] = withHours;
  return {
    jobs: log.length,
    signed: log.filter((e) => e.status === "signed").length,
    waiting: log.filter((e) => e.status === "awaiting_signature").length,
    spend: log.reduce((s, e) => s + Number(e.cost_usd ?? 0), 0),
    lastOn: sorted[0]?.performed_on ?? null,
    hours: latest?.engine_hours ?? null,
    /** Hours run between the last two entries that recorded them. */
    hoursRun: latest && previous ? { hours: latest.engine_hours! - previous.engine_hours!, since: previous.performed_on } : null,
    /** Jobs done in the last 30 days. */
    jobsLast30: log.filter((e) => e.performed_on >= isoDaysAgo(30, now)).length,
    recent: sorted.slice(0, 3),
  };
}
