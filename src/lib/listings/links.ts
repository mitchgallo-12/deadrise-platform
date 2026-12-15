// Links out to YachtWorld's own search pages for boats like one in the Marina.
//
// We build an address and the member's browser goes there. Nothing is fetched,
// copied or stored from YachtWorld: Boats Group's terms forbid copying or
// monitoring their listings (see the README). The address format was checked
// by hand on 15 Dec 2026: /boats-for-sale/<make or type>/length-<min>,<max>/year-<min>,<max>/
import type { HullType } from "@/lib/segments";

const BASE = "https://www.yachtworld.com/boats-for-sale";

/** YachtWorld's power-boat class for each of our hull types. */
const CLASS: Record<HullType, string | null> = {
  convertible: "class-power-convertible",
  express: "class-power-express-cruiser",
  "center console": "class-power-center",
  walkaround: "class-power-walk",
  other: "class-power-sport-fishing",
};

/** "Jarrett Bay" to "jarrett-bay", "F&S" to "f-and-s". */
export function makeSlug(builder: string): string {
  return builder
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export type SimilarSearch = { label: string; href: string };

/**
 * Two searches for boats like this one: same builder, size and age when the
 * builder is known, and same type, size and age always.
 */
export function yachtWorldSearches(h: { builder?: string | null; hull_type: string; length_ft: number; year: number }): SimilarSearch[] {
  const len = Number(h.length_ft);
  const lo = Math.max(10, Math.floor(len * 0.9));
  const hi = Math.ceil(len * 1.1);
  const filters = `length-${lo},${hi}/year-${h.year - 3},${h.year + 3}/`;
  const out: SimilarSearch[] = [];
  const slug = h.builder ? makeSlug(h.builder) : "";
  if (slug) out.push({ label: `${h.builder}, ${lo}–${hi} ft, ${h.year - 3}–${h.year + 3}`, href: `${BASE}/make-${slug}/${filters}` });
  const cls = CLASS[h.hull_type as HullType] ?? CLASS.other;
  out.push({ label: `Any ${h.hull_type === "other" ? "sportfish" : h.hull_type}, ${lo}–${hi} ft, ${h.year - 3}–${h.year + 3}`, href: `${BASE}/type-power/${cls}/${filters}` });
  return out;
}
