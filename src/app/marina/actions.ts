"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { entryForm, fields, firstError, hullForm, shopForm } from "@/lib/forms";
import { helmHref } from "@/lib/helm/href";
import { requireUser } from "@/lib/supabase/server";

// Each form lives in a drawer on the helm; send the answer back to that drawer.
const back = (path: string, msg: string) => redirect(`${path}&msg=${encodeURIComponent(msg)}`);
const hullPath = (id: string) => helmHref({ panel: "hull", id });
const REGISTER = helmHref({ panel: "register" });

export async function addHull(form: FormData) {
  const { db } = await requireUser();
  const parsed = hullForm.safeParse(fields(form));
  if (!parsed.success) back(REGISTER, firstError(parsed.error));
  const { data, error } = await db.from("hulls").insert(parsed.data!).select("id").single();
  if (error) back(REGISTER, error.message);
  revalidatePath("/");
  back(hullPath(data!.id), "Registered. Its service log starts here.");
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
