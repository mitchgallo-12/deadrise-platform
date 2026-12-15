"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";

export async function signEntry(form: FormData) {
  const { db } = await requireUser("/shop");
  const approve = form.get("decision") === "sign";
  const note = String(form.get("note") ?? "").trim().slice(0, 500) || null;
  const { error } = await db.rpc("sign_service_entry", {
    p_entry: String(form.get("entry_id")),
    p_approve: approve,
    p_note: note,
  });
  revalidatePath("/shop");
  redirect(`/shop?msg=${encodeURIComponent(error ? error.message : approve ? "Signed." : "Declined.")}`);
}
