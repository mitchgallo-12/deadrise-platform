// The USCG tables in an in-memory Postgres: provenance, history, hull matching
// and who can see what. Same stand-in for Supabase's auth schema as db.test.ts.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const MIGRATIONS = join(__dirname, "..", "supabase", "migrations");
const AUTH_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to service_role;
`;

const OWNER = "00000000-0000-0000-0000-00000000000a";
const OTHER = "00000000-0000-0000-0000-00000000000b";
const EDITOR = "00000000-0000-0000-0000-00000000000d";

let db: PGlite;
let hullId: string;

async function as<T>(user: string | null, fn: (q: PGlite) => Promise<T>, role?: string): Promise<T> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false);`);
  await db.exec(`set role ${role ?? (user ? "authenticated" : "anon")}`);
  try {
    return await fn(db);
  } finally {
    await db.exec("reset role");
  }
}

const ingest = (user: string | null, run: string | null, at: string, vessel: object, role?: string) =>
  as(
    user,
    (q) =>
      q.query<{ id: string }>("select public.uscg_ingest($1, $2, $3, $4, $5) as id", [
        run, "psix", "PSIX VesselID 900001", at, JSON.stringify(vessel),
      ]),
    role,
  ).then((r) => r.rows[0].id);

const VESSEL = {
  psix_vessel_id: 900001,
  official_number: "0123456",
  hin: "SMP61012K516",
  values: {
    vessel_name: "SAMPLE WIND",
    official_number: "123456",
    hin: "SMP61012K516",
    length_ft: "56.4",
    year_built: "2016",
    managing_owner: "SAMPLE HOLDINGS LLC",
    document: ["Certificate of Documentation, no. C-1, issued 2025-03-01, expires 2026-03-31"],
  },
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const f of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  for (const [id, email] of [[OWNER, "o@example.com"], [OTHER, "x@example.com"], [EDITOR, "e@example.com"]]) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  }
  await db.query("update public.profiles set is_editor = true where id = $1", [EDITOR]);
  const r = await as(OWNER, (q) =>
    q.query<{ id: string }>(
      `insert into public.hulls (name, hull_type, length_ft, year, hin)
       values ('Sample Wind', 'convertible', 61, 2016, 'smp-61012-k516') returning id`,
    ),
  );
  hullId = r.rows[0].id;
}, 60_000);

describe("USCG ingest", () => {
  let vesselId: string;
  let runId: string;

  it("records every value with its source and links the hull by HIN", async () => {
    runId = (
      await as(EDITOR, (q) =>
        q.query<{ id: string }>("insert into public.uscg_import_runs (source, triggered_by) values ('psix', 'editor') returning id"),
      )
    ).rows[0].id;
    vesselId = await ingest(EDITOR, runId, "2026-12-01T12:00:00Z", VESSEL);

    const v = (await db.query("select official_number, hin, hull_id, match from public.uscg_vessels where id = $1", [vesselId])).rows;
    expect(v).toEqual([{ official_number: "123456", hin: "SMP61012K516", hull_id: hullId, match: "hin" }]);

    const obs = (await db.query<{ n: number }>("select count(*)::int as n from public.uscg_observations where vessel_id = $1 and source = 'psix' and source_ref = 'PSIX VesselID 900001'", [vesselId])).rows;
    expect(obs[0].n).toBe(7);

    const h = (await db.query("select official_number from public.hulls where id = $1", [hullId])).rows;
    expect(h).toEqual([{ official_number: "123456" }]);
  });

  it("confirms unchanged values instead of copying them", async () => {
    await ingest(EDITOR, runId, "2026-12-08T12:00:00Z", VESSEL);
    const r = (
      await db.query("select count(*)::int as n, min(first_seen_at)::text as first, max(last_seen_at)::text as last from public.uscg_observations where vessel_id = $1 and field = 'vessel_name'", [vesselId])
    ).rows;
    expect(r).toEqual([{ n: 1, first: "2026-12-01 12:00:00+00", last: "2026-12-08 12:00:00+00" }]);
  });

  it("keeps a rename and a new managing owner as history", async () => {
    await ingest(EDITOR, runId, "2026-12-15T12:00:00Z", {
      ...VESSEL,
      values: { ...VESSEL.values, vessel_name: "SAMPLE WIND TOO", managing_owner: "OTHER SAMPLE LLC", document: ["Certificate of Documentation, no. C-2, issued 2026-03-01, expires 2027-03-31"] },
    });
    const changes = (
      await as(EDITOR, (q) => q.query("select field, old_value, new_value from public.uscg_changes where vessel_id = $1 order by field", [vesselId]))
    ).rows;
    expect(changes).toEqual([
      { field: "managing_owner", old_value: "SAMPLE HOLDINGS LLC", new_value: "OTHER SAMPLE LLC" },
      { field: "vessel_name", old_value: "SAMPLE WIND", new_value: "SAMPLE WIND TOO" },
    ]);
    const current = (
      await as(EDITOR, (q) => q.query<{ field: string; value: string }>("select field, value from public.uscg_current where vessel_id = $1 and field in ('vessel_name', 'document') order by value", [vesselId]))
    ).rows;
    expect(current.map((c) => c.value)).toEqual([
      "Certificate of Documentation, no. C-1, issued 2025-03-01, expires 2026-03-31",
      "Certificate of Documentation, no. C-2, issued 2026-03-01, expires 2027-03-31",
      "SAMPLE WIND TOO",
    ]);
    const run = (await db.query("select vessels_seen, values_changed, hulls_linked from public.uscg_import_runs where id = $1", [runId])).rows;
    expect(run).toEqual([{ vessels_seen: 3, values_changed: 2, hulls_linked: 1 }]);
  });

  it("rejects a field it does not know", async () => {
    await expect(ingest(EDITOR, null, "2026-12-15T12:00:00Z", { official_number: "999", values: { owner_address: "1 Main St" } })).rejects.toThrow(/Unknown USCG field/);
  });

  it("lets the scheduled job write with the service role", async () => {
    const id = await ingest(null, null, "2026-12-15T12:00:00Z", { official_number: "555555", values: { vessel_name: "SAMPLE TIDE" } }, "service_role");
    expect(id).toBeTruthy();
  });
});

describe("who sees USCG data", () => {
  it("keeps the tables from members and the public", async () => {
    for (const t of ["uscg_vessels", "uscg_observations", "uscg_current", "uscg_changes", "uscg_import_runs"]) {
      const r = await as(OWNER, (q) => q.query<{ n: number }>(`select count(*)::int as n from public.${t}`));
      expect(r.rows[0].n).toBe(0);
      await expect(as(null, (q) => q.query(`select 1 from public.${t}`))).rejects.toThrow(/permission denied/);
    }
  });

  it("stops a member from writing USCG data", async () => {
    await expect(ingest(OWNER, null, "2026-12-15T12:00:00Z", { official_number: "777", values: { vessel_name: "X" } })).rejects.toThrow();
  });

  it("shows the owner their hull's record without the managing owner", async () => {
    const r = (await as(OWNER, (q) => q.query<{ field: string }>("select field from public.hull_uscg_record($1)", [hullId]))).rows;
    const fields = r.map((x) => x.field);
    expect(fields).toContain("vessel_name");
    expect(fields).toContain("length_ft");
    expect(fields).not.toContain("managing_owner");
  });

  it("shows nothing to someone else", async () => {
    const r = (await as(OTHER, (q) => q.query("select * from public.hull_uscg_record($1)", [hullId]))).rows;
    expect(r).toEqual([]);
  });
});
