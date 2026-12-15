import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";
import { isSampleMode } from "@/lib/helm/sample";

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a server component, where cookies are read-only. The
          // middleware refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/** The signed-in user, or a redirect to sign in. */
export async function requireUser(next = "/") {
  // Sample mode has no database behind it, so nothing can be saved.
  if (isSampleMode()) redirect(helmHref({ msg: "Sample mode: nothing is saved." }));
  const db = await supabaseServer();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect(helmHref({ panel: "signin", next }));
  return { db, user };
}

export async function requireEditor() {
  const { db, user } = await requireUser(helmHref({ panel: "editor" }));
  const { data } = await db.from("profiles").select("is_editor").eq("id", user.id).single();
  if (!data?.is_editor) redirect("/");
  return { db, user };
}
