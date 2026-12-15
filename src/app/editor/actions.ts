"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseBrokerCsv, VERIFICATIONS } from "@/lib/brokerCsv";
import { fields, firstError } from "@/lib/forms";
import { HULL_TYPES } from "@/lib/segments";
import { requireEditor } from "@/lib/supabase/server";

const back = (msg: string): never => redirect(`/editor?msg=${encodeURIComponent(msg)}`);

export async function reviewSubmission(form: FormData) {
  const { db } = await requireEditor();
  const status = form.get("decision") === "accept" ? "accepted" : "rejected";
  const { error } = await db
    .from("cost_submissions")
    .update({ status, editor_note: String(form.get("note") ?? "").trim() || null })
    .eq("id", String(form.get("id")));
  if (error) back(error.message);
  revalidatePath("/editor");
}

const saleForm = z.object({
  sold_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  price_usd: z.coerce.number().positive(),
  hull_type: z.enum(HULL_TYPES),
  length_ft: z.coerce.number().min(10).max(300),
  year: z.coerce.number().int().min(1900).max(2100),
  engine_hours: z
    .string()
    .trim()
    .transform((s) => (s ? Number(s.replace(/,/g, "")) : null))
    .pipe(z.number().int().min(0).nullable()),
  builder_name: z.string().trim().transform((s) => s || null),
  source_name: z.string().trim().min(2, "Name the source"),
  verification: z.enum(VERIFICATIONS),
});

export async function addSale(form: FormData) {
  const { db } = await requireEditor();
  const parsed = saleForm.safeParse(fields(form));
  if (!parsed.success) back(firstError(parsed.error));
  const { error } = await db.from("sales").insert(parsed.data!);
  if (error) back(error.message);
  revalidatePath("/editor");
  back("Sale recorded.");
}

const listingForm = z.object({
  description: z.string().trim().min(3),
  hull_type: z.enum(HULL_TYPES),
  length_ft: z.coerce.number().min(10).max(300),
  year: z.coerce.number().int().min(1900).max(2100),
  engine_hours: z
    .string()
    .trim()
    .transform((s) => (s ? Number(s.replace(/,/g, "")) : null))
    .pipe(z.number().int().min(0).nullable()),
  source: z.string().trim().min(2),
  url: z
    .string()
    .trim()
    .transform((s) => s || null)
    .pipe(z.url().nullable()),
  first_listed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  asking_usd: z.coerce.number().positive(),
});

export async function addListing(form: FormData) {
  const { db } = await requireEditor();
  const parsed = listingForm.safeParse(fields(form));
  if (!parsed.success) back(firstError(parsed.error));
  const { error } = await db.from("listings").insert(parsed.data!);
  if (error) back(error.message);
  revalidatePath("/editor");
  back("Listing added.");
}

export async function addPriceChange(form: FormData) {
  const { db } = await requireEditor();
  const listing_id = String(form.get("listing_id"));
  const asking = Number(String(form.get("asking_usd")).replace(/[$,]/g, ""));
  const on_date = String(form.get("on_date"));
  if (!(asking > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(on_date)) back("Give a date and the new asking price.");
  const { error } = await db.from("price_events").insert({ listing_id, asking_usd: asking, on_date });
  if (error) back(error.message);
  const status = String(form.get("status") ?? "");
  if (["listed", "under contract", "sold", "withdrawn"].includes(status)) {
    await db.from("listings").update({ status }).eq("id", listing_id);
  }
  revalidatePath("/editor");
  back("Price change recorded.");
}

export async function importBrokerFile(form: FormData) {
  const { db } = await requireEditor();
  const file = form.get("file");
  const source = String(form.get("source_name") ?? "").trim();
  const verification = String(form.get("verification") ?? "broker_reported") as (typeof VERIFICATIONS)[number];
  const importAnyway = form.get("import_anyway") === "on";
  if (!(file instanceof File) || file.size === 0) back("Choose a CSV file.");
  if (source.length < 2) back("Name the broker or person who sent the file.");
  if (!VERIFICATIONS.includes(verification)) back("Pick how the figures were verified.");

  const text = await (file as File).text();
  const { rows, errors, unknownColumns } = parseBrokerCsv(text, verification);
  const ignored = unknownColumns.length ? ` Ignored columns: ${unknownColumns.join(", ")}.` : "";
  if (errors.length && (!importAnyway || rows.length === 0)) {
    const list = errors.slice(0, 8).map((e) => `line ${e.line}: ${e.message}`).join("; ");
    back(
      `Nothing imported. ${errors.length} row${errors.length > 1 ? "s" : ""} could not be read (${list}${errors.length > 8 ? "; …" : ""}). Fix the file, or tick "import the rows that read cleanly".${ignored}`,
    );
  }

  const { data: batch, error: batchErr } = await db
    .from("import_batches")
    .insert({ source_name: source, filename: (file as File).name, row_count: rows.length })
    .select("id")
    .single();
  if (batchErr) back(batchErr.message);
  const { error } = await db
    .from("sales")
    .insert(rows.map((r) => ({ ...r, source_name: source, import_batch_id: batch!.id })));
  if (error) {
    await db.from("import_batches").delete().eq("id", batch!.id);
    back(error.message);
  }
  revalidatePath("/editor");
  revalidatePath("/market");
  back(`Imported ${rows.length} sale${rows.length === 1 ? "" : "s"} from ${source}.${errors.length ? ` Skipped ${errors.length} row(s) that could not be read.` : ""}${ignored}`);
}
