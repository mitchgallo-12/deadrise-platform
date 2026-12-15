// Length bands used across the site. Keep in step with public.length_band()
// in the database migration.
export const LENGTH_BANDS = ["under 35 ft", "35–45 ft", "46–55 ft", "56–65 ft", "66 ft and up"] as const;
export type LengthBand = (typeof LENGTH_BANDS)[number];

export function lengthBand(lengthFt: number): LengthBand {
  if (lengthFt < 35) return "under 35 ft";
  if (lengthFt < 46) return "35–45 ft";
  if (lengthFt < 56) return "46–55 ft";
  if (lengthFt < 66) return "56–65 ft";
  return "66 ft and up";
}

export const HULL_TYPES = ["convertible", "express", "center console", "walkaround", "other"] as const;
export type HullType = (typeof HULL_TYPES)[number];

export const JOB_CATEGORIES = [
  "engine",
  "stabilizer",
  "electronics",
  "hull and bottom",
  "survey",
  "rigging and canvas",
  "other",
] as const;
export type JobCategory = (typeof JOB_CATEGORIES)[number];

export const SHOP_KINDS = [
  "yard",
  "engine shop",
  "electronics shop",
  "surveyor",
  "dealer technician",
  "canvas and rigging",
  "other",
] as const;
export type ShopKind = (typeof SHOP_KINDS)[number];
