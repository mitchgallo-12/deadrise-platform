"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safeNext";

export async function sendLink(form: FormData) {
  const email = String(form.get("email") ?? "").trim();
  const next = safeNext(String(form.get("next") ?? "/marina"));
  if (!email.includes("@")) redirect(`/login?error=${encodeURIComponent("Enter an email address.")}`);

  const db = await supabaseServer();
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { error } = await db.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) redirect(`/login?error=${encodeURIComponent(error.message)}`);
  redirect("/login?sent=1");
}
