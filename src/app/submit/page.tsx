import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default function Submit() {
  redirect(helmHref({ panel: "soundings" }));
}
