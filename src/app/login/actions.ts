"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { helmHref } from "@/lib/helm/href";
import { isSampleMode } from "@/lib/helm/sample";
import { safeNext } from "@/lib/safeNext";

export async function sendLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const next = safeNext(String(form.get("next") ?? "/"));
  const signin = (extra: Record<string, string>) => helmHref({ panel: "signin", next, ...extra });
  if (!email.includes("@")) redirect(signin({ error: "Enter an email address." }));
  if (isSampleMode()) redirect(signin({ error: "Sample mode has no accounts." }));

  const db = await supabaseServer();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { error } = await db.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) redirect(signin({ error: error.message }));
  redirect(signin({ sent: "1" }));
}
