// Validation for the forms people fill in. The database enforces the same
// limits; these give a readable message before a round trip.
import { z } from "zod";
import { LOAD_CONDITIONS } from "./hullWeight";
import { HULL_TYPES, JOB_CATEGORIES, SHOP_KINDS } from "./segments";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => (s === "" ? null : s));
const optionalNumber = (schema: z.ZodNumber) =>
  z
    .string()
    .trim()
    .transform((s) => s.replace(/[$,\s]/g, ""))
    .transform((s, ctx) => {
      if (s === "") return null;
      const n = Number(s);
      const r = schema.safeParse(n);
      if (!r.success) {
        ctx.addIssue({ code: "custom", message: r.error.issues[0]?.message ?? "not a number" });
        return z.NEVER;
      }
      return r.data;
    });

export const hullForm = z.object({
  name: z.string().trim().min(1, "Give the boat's name").max(80),
  hull_type: z.enum(HULL_TYPES),
  length_ft: z.coerce.number().min(10, "Length in feet, 10 or more").max(300),
  year: z.coerce.number().int().min(1900).max(2100),
  engine_make: text(40),
  engine_model: text(40),
  engine_count: z.coerce.number().int().min(0).max(6),
  equipment: z
    .string()
    .trim()
    .transform((s) =>
      s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  hin: text(20),
  builder_hull_no: text(20),
  home_port: text(80),
  // The brief and the build. Optional, so older forms and imports still parse.
  brief: text(600).optional(),
  answer: text(600).optional(),
  from_last_build: text(600).optional(),
  // Builder-stated weight. A weight without a stated load is saved as
  // "unknown"; a load or source without a weight is dropped.
  displacement_lb: z
    .string()
    .optional()
    .transform((v) => v ?? "")
    .pipe(optionalNumber(z.number().int("Weight in whole pounds").min(500, "Weight in pounds, 500 or more").max(2_000_000))),
  displacement_condition: z.enum(LOAD_CONDITIONS).or(z.literal("")).optional(),
  displacement_source: text(200).optional(),
}).transform(({ displacement_condition, displacement_source, ...h }) => ({
  ...h,
  displacement_lb: h.displacement_lb ?? null,
  displacement_condition: h.displacement_lb == null ? null : displacement_condition || "unknown",
  displacement_source: h.displacement_lb == null ? null : (displacement_source ?? null),
}));

export const entryForm = z.object({
  performed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  engine_hours: optionalNumber(z.number().int().min(0).max(100_000)),
  category: z.enum(JOB_CATEGORIES),
  equipment: text(80),
  job: z.string().trim().min(3, "Say what was done").max(2000),
  parts: text(1000),
  cost_usd: optionalNumber(z.number().min(0).max(50_000_000)),
  days_out_of_service: optionalNumber(z.number().int().min(0).max(3650)),
  shop_id: z
    .string()
    .trim()
    .transform((s) => (s === "" || s === "none" || s === "new" ? null : s))
    .pipe(z.uuid().nullable()),
});

export const shopForm = z.object({
  new_shop_name: z.string().trim().min(2).max(120),
  new_shop_kind: z.enum(SHOP_KINDS),
  new_shop_town: text(80),
  new_shop_state: text(2),
});

export const submissionForm = z.object({
  what: z.string().trim().min(3, "Say what it was").max(300),
  category: z.enum(JOB_CATEGORIES),
  boat: text(120),
  cost_usd: optionalNumber(z.number().min(0).max(200_000_000)),
  shop_and_town: text(160),
  contact_email: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : s))
    .pipe(z.email("That email address looks wrong").nullable()),
});

/** FormData to a plain object of strings, for the schemas above. */
export function fields(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string") out[k] = v;
  return out;
}

export function firstError(err: z.ZodError): string {
  const i = err.issues[0];
  return i ? `${i.path.join(".") || "form"}: ${i.message}` : "Something in the form is not right.";
}

export const OFFER_STATUSES = ["for sale", "open to offers"] as const;

/** An owner putting their boat forward to other members. */
export const offerForm = z.object({
  status: z.enum(OFFER_STATUSES),
  asking_usd: optionalNumber(z.number().min(1000, "Asking price in dollars, 1,000 or more").max(200_000_000)),
  note: text(1000),
  // A checkbox sends "on" when ticked and nothing when not.
  show_name: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

export const builderForm = z.object({
  builder: z.string().trim().min(2, "Give the builder's name").max(80),
});

/** A member asking an owner about a boat that is offered. */
export const inquiryForm = z.object({
  contact: z.string().trim().min(3, "Say how the owner can reach you").max(200),
  message: z.string().trim().min(3, "Write a line to the owner").max(2000),
});
