import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default async function Search({ searchParams }: { searchParams: Promise<{ q?: string; category?: string }> }) {
  const { q, category } = await searchParams;
  redirect(helmHref({ panel: "search", q, category }));
}
