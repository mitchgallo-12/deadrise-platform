"use server";

import { redirect } from "next/navigation";
import { fields, firstError, submissionForm } from "@/lib/forms";
import { helmHref } from "@/lib/helm/href";
import { isSampleMode } from "@/lib/helm/sample";
import { supabaseServer } from "@/lib/supabase/server";

export async function sendCost(form: FormData) {
  const parsed = submissionForm.safeParse(fields(form));
  if (!parsed.success) redirect(helmHref({ panel: "soundings", msg: firstError(parsed.error) }));
  if (isSampleMode()) redirect(helmHref({ panel: "soundings", msg: "Sample mode: nothing is saved." }));
  const db = await supabaseServer();
  // No .select() afterwards: the public may send a submission but not read one back.
  const { error } = await db.from("cost_submissions").insert(parsed.data!);
  if (error) redirect(helmHref({ panel: "soundings", msg: error.message }));
  redirect(helmHref({ panel: "soundings", sent: "1" }));
}
