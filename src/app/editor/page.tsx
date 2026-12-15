import { redirect } from "next/navigation";
import { helmHref } from "@/lib/helm/href";

export default function Editor() {
  redirect(helmHref({ panel: "editor" }));
}
