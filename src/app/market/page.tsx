import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default function Market() {
  redirect(helmHref({ panel: "market" }));
}
