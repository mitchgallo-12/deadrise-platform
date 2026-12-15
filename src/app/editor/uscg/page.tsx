import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default async function UscgDesk({ searchParams }: { searchParams: Promise<{ hin?: string; on?: string; name?: string; year?: string }> }) {
  const { hin, on, name, year } = await searchParams;
  redirect(helmHref({ panel: "uscg", hin, on, name, year }));
}
