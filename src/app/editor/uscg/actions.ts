"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { finishRun, ingest, startRun } from "@/lib/uscg/ingest";
import { fetchVessel } from "@/lib/uscg/psix";
import { requireEditor } from "@/lib/supabase/server";

const back = (msg: string): never => redirect(`/editor/uscg?msg=${encodeURIComponent(msg)}`);

/** Import everything PSIX holds on one vessel and watch it from now on. */
export async function trackPsixVessel(form: FormData) {
  const { db } = await requireEditor();
  const vesselId = Number(form.get("vessel_id"));
  if (!Number.isInteger(vesselId) || vesselId <= 0) back("That PSIX vessel id is not right.");
  const run = await startRun(db, "psix", "editor", `PSIX VesselID ${vesselId}, added from the editor desk`);
  let msg: string;
  try {
    const rec = await fetchVessel(vesselId);
    if (rec) {
      await ingest(db, run, "psix", `PSIX VesselID ${vesselId}`, new Date(), rec);
      await finishRun(db, run);
      msg = `Imported ${rec.values.vessel_name ?? `PSIX vessel ${vesselId}`}.`;
    } else {
      await finishRun(db, run, "Not found in PSIX");
      msg = "PSIX has no vessel with that id.";
    }
  } catch (e) {
    await finishRun(db, run, e);
    msg = `PSIX lookup failed: ${(e as Error).message}`;
  }
  revalidatePath("/editor/uscg");
  back(msg);
}

export async function linkHull(form: FormData) {
  const { db } = await requireEditor();
  const hullId = String(form.get("hull_id") ?? "");
  const { error } = await db
    .from("uscg_vessels")
    .update(hullId ? { hull_id: hullId, match: "editor" } : { hull_id: null, match: null })
    .eq("id", String(form.get("id")));
  if (error) back(error.message);
  revalidatePath("/editor/uscg");
  back(hullId ? "Linked to the hull." : "Link removed.");
}

export async function setWatch(form: FormData) {
  const { db } = await requireEditor();
  const watch = form.get("watch") === "on";
  const { error } = await db.from("uscg_vessels").update({ watch }).eq("id", String(form.get("id")));
  if (error) back(error.message);
  revalidatePath("/editor/uscg");
  back(watch ? "Back on the weekly refresh." : "Taken off the weekly refresh.");
}
