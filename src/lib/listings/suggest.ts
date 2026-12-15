// Why a boat is suggested, in words. The scoring itself is in the database,
// in public.suggested_boats(); keep the two in step.

export type Suggestion = {
  hull_id: string;
  name: string | null;
  builder: string | null;
  hull_type: string;
  length_ft: number;
  year: number;
  engine_make: string | null;
  engine_model: string | null;
  engine_count: number;
  home_port: string | null;
  status: "for sale" | "open to offers";
  asking_usd: number | null;
  note: string | null;
  listed_on: string;
  like_hull_id: string;
  like_hull_name: string;
  same_builder: boolean;
  same_type: boolean;
  length_diff_pct: number;
  year_diff: number;
  same_engine: boolean;
  score: number;
};

/** "Same builder as Marsh Hen, within 5% of her length, 2 years apart". */
export function suggestionReasons(s: Pick<Suggestion, "like_hull_name" | "same_builder" | "same_type" | "length_diff_pct" | "year_diff" | "same_engine" | "hull_type">): string {
  const parts: string[] = [];
  if (s.same_builder) parts.push(`Same builder as ${s.like_hull_name}`);
  else if (s.same_type) parts.push(`${/^[aeiou]/i.test(s.hull_type) ? "An" : "A"} ${s.hull_type} like ${s.like_hull_name}`);
  parts.push(s.length_diff_pct === 0 ? "the same length" : `within ${s.length_diff_pct}% of her length`);
  parts.push(s.year_diff === 0 ? "the same year" : `${s.year_diff} ${s.year_diff === 1 ? "year" : "years"} apart`);
  if (s.same_engine) parts.push("same engines");
  return parts.join(", ");
}
