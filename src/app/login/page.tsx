import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; sent?: string; error?: string }> }) {
  const { next, sent, error } = await searchParams;
  redirect(helmHref({ panel: "signin", next, sent, error }));
}
