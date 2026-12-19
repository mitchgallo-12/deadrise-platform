"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { builderForm, entryForm, fields, firstError, hullForm, inquiryForm, offerForm, shopForm } from "@/lib/forms";
import { helmHref } from "@/lib/helm/href";
import { requireUser } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof requireUser>>["db"];

/** The builder's id, adding the builder to the list if nobody has yet. Matching ignores case. */
async function builderId(db: Db, name: string): Promise<string> {
  const pattern = name.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: found } = await db.from("builders").select("id").ilike("name", pattern).limit(1).maybeSingle();
  if (found) return found.id as string;
  const { data, error } = await db.from("builders").insert({ name }).select("id").single();
  if (error?.code === "23505") {
    // Someone added it a moment ago, in different case.
    const { data: again } = await db.from("builders").select("id").ilike("name", pattern).limit(1).maybeSingle();
    if (again) return again.id as string;
  }
  if (error) throw new Error(error.message);
  return data!.id as string;
}

// Each form lives in a drawer on the helm; send the answer back to that drawer.
const back = (path: string, msg: string) => redirect(`${path}&msg=${encodeURIComponent(msg)}`);
const hullPath = (id: string) => helmHref({ panel: "hull", id });
const REGISTER = helmHref({ panel: "register" });

export async function addHull(form: FormData) {
  const { db } = await requireUser();
  const parsed = hullForm.safeParse(fields(form));
  if (!parsed.success) back(REGISTER, firstError(parsed.error));
  const builder = (form.get("builder") as string | null)?.trim().slice(0, 80) || null;
  let builder_id: string | null = null;
  if (builder) {
    try {
      builder_id = await builderId(db, builder);
    } catch (e) {
      back(REGISTER, (e as Error).message);
    }
  }
  const { data, error } = await db.from("hulls").insert({ ...parsed.data!, builder_id }).select("id").single();
  if (error) back(REGISTER, error.message);
  revalidatePath("/");
  back(hullPath(data!.id), "Registered. Its service log starts here.");
}

/**
 * Change the particulars of a boat already in the Marina: weight, engines,
 * equipment and the rest. Owners and editors only; the database holds to that
 * whatever this page does. A blank builder clears it, a blank weight clears
 * the weight with its load and source.
 */
export async function updateHull(hullId: string, form: FormData) {
  const path = hullPath(hullId);
  const editPath = helmHref({ panel: "hull", id: hullId, edit: "1" });
  const { db } = await requireUser(path);
  const parsed = hullForm.safeParse(fields(form));
  if (!parsed.success) back(editPath, firstError(parsed.error));
  const builder = (form.get("builder") as string | null)?.trim().slice(0, 80) || null;
  let builder_id: string | null = null;
  if (builder) {
    try {
      builder_id = await builderId(db, builder);
    } catch (e) {
      back(editPath, (e as Error).message);
    }
  }
  // Name the columns one by one, so nothing else on the row can be set from here.
  const h = parsed.data!;
  const { data, error } = await db
    .from("hulls")
    .update({
      name: h.name,
      hull_type: h.hull_type,
      length_ft: h.length_ft,
      year: h.year,
      engine_make: h.engine_make,
      engine_model: h.engine_model,
      engine_count: h.engine_count,
      equipment: h.equipment,
      hin: h.hin,
      builder_hull_no: h.builder_hull_no,
      home_port: h.home_port,
      brief: h.brief ?? null,
      answer: h.answer ?? null,
      from_last_build: h.from_last_build ?? null,
      displacement_lb: h.displacement_lb,
      displacement_condition: h.displacement_condition,
      displacement_source: h.displacement_source,
      builder_id,
    })
    .eq("id", hullId)
    .select("id");
  if (error) back(editPath, error.code === "23505" ? "Another boat in the Marina already has that HIN." : error.message);
  // Row-level security turns a refused update into zero rows, not an error.
  if (!data?.length) back(path, "Only her owners can change her particulars.");
  revalidatePath("/");
  back(path, "Saved.");
}

export async function addEntry(hullId: string, form: FormData) {
  const path = hullPath(hullId);
  const { db } = await requireUser(path);
  const raw = fields(form);

  // A shop that isn't in the list yet can be added in the same step.
  if (raw.shop_id === "new") {
    const shop = shopForm.safeParse(raw);
    if (!shop.success) back(path, firstError(shop.error));
    const { data, error } = await db
      .from("shops")
      .insert({
        name: shop.data!.new_shop_name,
        kind: shop.data!.new_shop_kind,
        town: shop.data!.new_shop_town,
        state: shop.data!.new_shop_state?.toUpperCase() ?? null,
      })
      .select("id")
      .single();
    if (error) back(path, error.code === "23505" ? "That shop is already in the list. Pick it there." : error.message);
    raw.shop_id = data!.id;
  }

  const parsed = entryForm.safeParse(raw);
  if (!parsed.success) back(path, firstError(parsed.error));
  const { error } = await db.from("service_entries").insert({ hull_id: hullId, ...parsed.data! });
  if (error) back(path, error.message);
  revalidatePath("/");
  back(path, parsed.data!.shop_id ? "Logged. The shop has been asked to sign it." : "Logged.");
}

export async function setCostVisible(hullId: string, entryId: string, visible: boolean) {
  const { db } = await requireUser(hullPath(hullId));
  const { error } = await db.from("service_entries").update({ cost_visible_to_buyers: visible }).eq("id", entryId);
  if (error) back(hullPath(hullId), error.message);
  revalidatePath("/");
}

export async function setBuilder(hullId: string, form: FormData) {
  const path = hullPath(hullId);
  const { db } = await requireUser(path);
  const parsed = builderForm.safeParse(fields(form));
  if (!parsed.success) back(path, firstError(parsed.error));
  let id: string | null = null;
  try {
    id = await builderId(db, parsed.data!.builder);
  } catch (e) {
    back(path, (e as Error).message);
  }
  const { error } = await db.from("hulls").update({ builder_id: id }).eq("id", hullId);
  if (error) back(path, error.message);
  revalidatePath("/");
  back(path, "Builder saved.");
}

/** Put the boat forward to members with similar boats, or change how it is offered. */
export async function setOffer(hullId: string, form: FormData) {
  const path = hullPath(hullId);
  const { db } = await requireUser(path);
  const parsed = offerForm.safeParse(fields(form));
  if (!parsed.success) back(path, firstError(parsed.error));
  const { error } = await db.from("hull_offers").upsert({ hull_id: hullId, ...parsed.data! }, { onConflict: "hull_id" });
  if (error) back(path, error.message);
  revalidatePath("/");
  back(path, "Offered. Members with boats like her will see her under You might like.");
}

export async function withdrawOffer(hullId: string) {
  const path = hullPath(hullId);
  const { db } = await requireUser(path);
  const { error } = await db.from("hull_offers").delete().eq("hull_id", hullId);
  if (error) back(path, error.message);
  revalidatePath("/");
  back(path, "Withdrawn. She no longer shows to other members.");
}

export async function askAboutBoat(hullId: string, form: FormData) {
  const path = helmHref({ panel: "likes", ask: hullId });
  const { db } = await requireUser(path);
  const parsed = inquiryForm.safeParse(fields(form));
  if (!parsed.success) back(path, firstError(parsed.error));
  const { error } = await db.from("offer_inquiries").insert({ hull_id: hullId, ...parsed.data! });
  if (error) back(path, error.code === "42501" ? "That boat is no longer offered." : error.message);
  back(helmHref({ panel: "likes" }), "Sent. The owner has your message and how to reach you.");
}

export async function dismissInquiry(hullId: string, inquiryId: string) {
  const { db } = await requireUser(hullPath(hullId));
  const { error } = await db.from("offer_inquiries").delete().eq("id", inquiryId);
  if (error) back(hullPath(hullId), error.message);
  revalidatePath("/");
}
