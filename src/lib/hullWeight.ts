// Builder-stated hull weight (displacement) and the footnote that goes with it.
// Spec sheets mark the figure with an asterisk and say underneath what load it
// was measured at. Keep LOAD_CONDITIONS in step with public.load_condition.

export const LOAD_CONDITIONS = ["dry", "half load", "full load", "unknown"] as const;
export type LoadCondition = (typeof LOAD_CONDITIONS)[number];

export const LOAD_CONDITION_LABELS: Record<LoadCondition, string> = {
  dry: "Dry",
  "half load": "Half load",
  "full load": "Full load",
  unknown: "Not stated",
};

const CONDITION_NOTE: Record<LoadCondition, string> = {
  dry: "dry, with no fuel, water, crew or gear aboard",
  "half load": "at half load, with fuel and water tanks half full",
  "full load": "at full load, with full tanks, crew and stores",
  unknown: "with the load condition not stated",
};

export type HullWeight = {
  displacement_lb: number | null;
  displacement_condition: LoadCondition | null;
  displacement_source: string | null;
};

/** "68,500 lb*", or null when no weight is recorded. */
export function formatDisplacement(h: HullWeight): string | null {
  if (h.displacement_lb == null) return null;
  return `${h.displacement_lb.toLocaleString("en-US")} lb*`;
}

/** The asterisked line that sits under the specs. */
export function displacementFootnote(h: HullWeight): string | null {
  if (h.displacement_lb == null) return null;
  const note = CONDITION_NOTE[h.displacement_condition ?? "unknown"];
  const source = h.displacement_source ? ` Source: ${h.displacement_source.replace(/\.$/, "")}.` : "";
  return `*Displacement as stated by the builder, ${note}. Builders differ in what each load includes.${source}`;
}
