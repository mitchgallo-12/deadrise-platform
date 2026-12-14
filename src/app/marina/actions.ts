"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { entryForm, fields, firstError, hullForm, shopForm } from "@/lib/forms";
import { requireUser } from "@/lib/supabase/server";

const back = (path: string, msg: string) => redirect(`${path}?msg=${encodeURIComponent(msg)}`);

export async function addHull(form: FormData) {
  const { db } = await requireUser();
  const parsed = hullForm.safeParse(fields(form));
  if (!parsed.success) back("/marina", firstError(parsed.error));
  const { data, error } = await db.from("hulls").insert(parsed.data!).select("id").single();
  if (error) back("/marina", error.message);
  redirect(`/marina/${data!.id}`);
}

export async function addEntry(hullId: string, form: FormData) {
  const { db } = await requireUser(`/marina/${hullId}`);
  const path = `/marina/${hullId}`;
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
  revalidatePath(path);
  back(path, parsed.data!.shop_id ? "Logged. The shop has been asked to sign it." : "Logged.");
}

export async function setCostVisible(hullId: string, entryId: string, visible: boolean) {
  const { db } = await requireUser(`/marina/${hullId}`);
  const { error } = await db.from("service_entries").update({ cost_visible_to_buyers: visible }).eq("id", entryId);
  if (error) back(`/marina/${hullId}`, error.message);
  revalidatePath(`/marina/${hullId}`);
}
