// Writes USCG records through uscg_ingest(), one import run at a time. Used by
// the editor desk (signed in as an editor) and by the scheduled script
// (service role key). Row-level security decides who may write.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UscgRecord, UscgSource } from "./record";

export type Trigger = "editor" | "schedule" | "script";

export async function startRun(db: SupabaseClient, source: UscgSource, triggeredBy: Trigger, description: string) {
  const { data, error } = await db
    .from("uscg_import_runs")
    .insert({ source, triggered_by: triggeredBy, description })
    .select("id")
    .single();
  if (error) throw new Error(`Could not start the import: ${error.message}`);
  return data.id as string;
}

export async function ingest(
  db: SupabaseClient,
  runId: string,
  source: UscgSource,
  sourceRef: string,
  fetchedAt: Date,
  record: UscgRecord,
): Promise<string> {
  const { data, error } = await db.rpc("uscg_ingest", {
    p_run: runId,
    p_source: source,
    p_source_ref: sourceRef,
    p_fetched_at: fetchedAt.toISOString(),
    p_vessel: record,
  });
  if (error) throw new Error(`Could not store vessel ${record.official_number ?? record.psix_vessel_id}: ${error.message}`);
  return data as string;
}

export async function finishRun(db: SupabaseClient, runId: string, error?: unknown) {
  await db
    .from("uscg_import_runs")
    .update({
      finished_at: new Date().toISOString(),
      error: error ? String(error instanceof Error ? error.message : error).slice(0, 1000) : null,
    })
    .eq("id", runId);
}
