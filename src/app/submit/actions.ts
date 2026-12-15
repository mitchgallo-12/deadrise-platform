"use server";

import { redirect } from "next/navigation";
import { fields, firstError, submissionForm } from "@/lib/forms";
import { supabaseServer } from "@/lib/supabase/server";

export async function sendCost(form: FormData) {
  const parsed = submissionForm.safeParse(fields(form));
  if (!parsed.success) redirect(`/submit?msg=${encodeURIComponent(firstError(parsed.error))}`);
  const db = await supabaseServer();
  // No .select() afterwards: the public may send a submission but not read one back.
  const { error } = await db.from("cost_submissions").insert(parsed.data!);
  if (error) redirect(`/submit?msg=${encodeURIComponent(error.message)}`);
  redirect("/submit?sent=1");
}
