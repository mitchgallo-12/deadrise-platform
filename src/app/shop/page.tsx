import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default function Shop() {
  redirect(helmHref({ panel: "shop" }));
}
