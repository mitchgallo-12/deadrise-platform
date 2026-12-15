import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default async function Hull({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(helmHref({ panel: "hull", id }));
}
