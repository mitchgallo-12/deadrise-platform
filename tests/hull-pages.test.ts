// Hull pages: what the public can read from the Coast Guard register, and the
// YachtWorld links, run against the real migrations in an in-memory Postgres.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { listingLinksSql, parseListingMatches } from "../src/lib/listings/matches";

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

const EDITOR = "00000000-0000-0000-0000-0000000000e1";
const MEMBER = "00000000-0000-0000-0000-0000000000e2";

let db: PGlite;

async function as<T>(user: string | null, fn: (q: PGlite) => Promise<T>): Promise<T> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false);`);
  await db.exec(user ? "set role authenticated" : "set role anon");
  try {
    return await fn(db);
  } finally {
    await db.exec("reset role");
  }
}

const ingest = (on: string, at: string, values: Record<string, string | string[]>) =>
  as(EDITOR, (q) =>
    q.query("select public.uscg_ingest(null, 'mvus', 'MVUS release 2026-12', $1, $2)", [at, JSON.stringify({ official_number: on, values })]),
  );

const CSV = `match,yw_year,yw_builder,yw_model_ft,asking_usd,location,uscg_name,official_number,uscg_year,uscg_length_ft,hailing_port,others,listing_url,note
strong,1987,Sample,50,999950,"Cape May, NJ",SAMPLE ONE,09000001,1987,50,"CAPE MAY, NJ",,https://www.yachtworld.com/yacht/1987-sample-50-10271335/,
possible,1993,Sample,44,249000,"Hampton Bays, NY",SAMPLE TWO,9000002,1993,44,,,https://www.yachtworld.com/yacht/1993-sample-44-9625227/,"It's a guess"
possible,1993,Sample,44,249000,"Hampton Bays, NY",,,,,,,https://www.yachtworld.com/yacht/1993-sample-44-9625228/,no official number
strong,2001,Sample,40,595000,"Manteo, NC",SAMPLE THREE,9000003,2001,40,,,https://example.com/not-yachtworld,
not in the hull list,2008,Sample,32,175000,"Georgetown, MD",,1,,,,,https://www.yachtworld.com/yacht/2008-sample-32-1/,
strong,1987,Sample,50,999950,"Cape May, NJ",SAMPLE ONE,9000001,1987,50,"CAPE MAY, NJ",,https://www.yachtworld.com/yacht/1987-sample-50-10271335/,repeat
`;

describe("reading the match spreadsheet", () => {
  it("keeps only official number, listing address and match", () => {
    const { links, skipped } = parseListingMatches(CSV);
    expect(links).toEqual([
      { official_number: "9000001", url: "https://www.yachtworld.com/yacht/1987-sample-50-10271335/", match: "strong" },
      { official_number: "9000002", url: "https://www.yachtworld.com/yacht/1993-sample-44-9625227/", match: "possible" },
    ]);
    expect(skipped).toBe(4);
  });

  it("writes no price or location into the SQL", () => {
    const sql = listingLinksSql(parseListingMatches(CSV).links, "2026-12-15");
    expect(sql).not.toMatch(/999950|249000|Cape May|Hampton/);
    expect(() => listingLinksSql([], "15 Dec")).toThrow();
  });
});

describe("hull pages in the database", () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(AUTH_STUB);
    for (const f of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
    for (const id of [EDITOR, MEMBER]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);
    await db.query("update public.profiles set is_editor = true where id = $1", [EDITOR]);

    await ingest("9000001", "2026-12-01", {
      vessel_name: "SAMPLE ONE", builder: "SAMPLE BOATWORKS", year_built: "1987", length_ft: "50", hailing_port: "CAPE MAY, NJ",
      hin: "SMP50001K787", managing_owner: "SAMPLE HOLDINGS LLC", document: ["Certificate of Documentation, expires 2027-03-31"], call_sign: "WDX0000",
    });
    await ingest("9000001", "2026-12-15", { vessel_name: "SAMPLE ONE II", hailing_port: "MANTEO, NC" });
    await ingest("9000002", "2026-12-15", { vessel_name: "SAMPLE TWO", builder: "SAMPLE YACHTS", year_built: "1993", length_ft: "44.4" });
    await ingest("9000003", "2026-12-15", { vessel_name: "ALPHA", builder: "SAMPLE BOATWORKS", year_built: "2001", length_ft: "40" });

    await as(EDITOR, (q) => q.exec(listingLinksSql(parseListingMatches(CSV).links, "2026-12-15")));
  }, 60_000);

  it("lets a visitor browse the register, with listing counts and filters", async () => {
    const all = await as(null, (q) => q.query<{ official_number: string; vessel_name: string; listings: number; total: string }>("select * from public.hull_register()"));
    expect(all.rows.map((r) => r.vessel_name)).toEqual(["ALPHA", "SAMPLE ONE II", "SAMPLE TWO"]);
    expect(Number(all.rows[0].total)).toBe(3);
    expect(all.rows.find((r) => r.official_number === "9000001")!.listings).toBe(1);
    // A "possible" match does not count as listed.
    expect(all.rows.find((r) => r.official_number === "9000002")!.listings).toBe(0);

    const listed = await as(null, (q) => q.query<{ official_number: string }>("select * from public.hull_register(p_listed => true)"));
    expect(listed.rows.map((r) => r.official_number)).toEqual(["9000001"]);

    const byBuilder = await as(null, (q) => q.query("select * from public.hull_register(p_builder => 'SAMPLE BOATWORKS', p_sort => 'year')"));
    expect(byBuilder.rows.map((r) => (r as { vessel_name: string }).vessel_name)).toEqual(["ALPHA", "SAMPLE ONE II"]);

    const byHin = await as(null, (q) => q.query("select * from public.hull_register(p_query => 'smp-50001-k787')"));
    expect(byHin.rows).toHaveLength(1);
    const byNumber = await as(null, (q) => q.query("select * from public.hull_register(p_query => 'ON 09000002')"));
    expect(byNumber.rows).toHaveLength(1);

    const builders = await as(null, (q) => q.query<{ builder: string; vessels: string }>("select * from public.hull_register_builders()"));
    expect(builders.rows[0]).toMatchObject({ builder: "SAMPLE BOATWORKS" });
    expect(Number(builders.rows[0].vessels)).toBe(2);
  });

  it("shows a visitor the public fields of one hull and never the owner, certificates or call sign", async () => {
    const page = await as(null, (q) => q.query<{ field: string; value: string }>("select * from public.hull_page('09000001')"));
    const fields = page.rows.map((r) => r.field);
    expect(fields).toContain("vessel_name");
    expect(fields).toContain("hin");
    expect(fields).not.toContain("managing_owner");
    expect(fields).not.toContain("document");
    expect(fields).not.toContain("call_sign");
    expect(page.rows.find((r) => r.field === "vessel_name")!.value).toBe("SAMPLE ONE II");

    const changes = await as(null, (q) => q.query<{ field: string; old_value: string; new_value: string }>("select * from public.hull_page_changes('9000001')"));
    expect(changes.rows.map((c) => [c.field, c.old_value, c.new_value]).sort()).toEqual([
      ["hailing_port", "CAPE MAY, NJ", "MANTEO, NC"],
      ["vessel_name", "SAMPLE ONE", "SAMPLE ONE II"],
    ]);

    const links = await as(null, (q) => q.query<{ url: string; match: string }>("select * from public.hull_page_listings('9000001')"));
    expect(links.rows).toEqual([{ url: "https://www.yachtworld.com/yacht/1987-sample-50-10271335/", match: "strong", checked_on: expect.anything() }]);
  });

  it("keeps the Coast Guard tables and the link table closed to the public and to members", async () => {
    await expect(as(null, (q) => q.query("select * from public.uscg_current"))).rejects.toThrow();
    await expect(as(null, (q) => q.query("select * from public.hull_listing_links"))).rejects.toThrow();
    const seen = await as(MEMBER, (q) => q.query("select * from public.hull_listing_links"));
    expect(seen.rows).toHaveLength(0);
    await expect(
      as(MEMBER, (q) => q.query("insert into public.hull_listing_links (official_number, url, match, checked_on) values ('1', 'https://www.yachtworld.com/yacht/x/', 'strong', '2026-12-15')")),
    ).rejects.toThrow();
  });

  it("accepts only YachtWorld listing addresses", async () => {
    await expect(
      as(EDITOR, (q) => q.query("insert into public.hull_listing_links (official_number, url, match, checked_on) values ('9000001', 'https://example.com/yacht/x/', 'strong', '2026-12-15')")),
    ).rejects.toThrow();
    await expect(
      as(EDITOR, (q) => q.query("insert into public.hull_listing_links (official_number, url, match, checked_on) values ('9000001', 'javascript:alert(1)', 'strong', '2026-12-15')")),
    ).rejects.toThrow();
  });

  it("loads the December matches", async () => {
    const sql = readFileSync(join(MIGRATIONS, "20261216000100_yachtworld_matches_dec_2026.sql"), "utf8");
    expect(sql).not.toMatch(/asking|\$|999950/);
    const n = await db.query<{ n: number }>("select count(*)::int as n from public.hull_listing_links where checked_on = '2026-12-15'");
    expect(n.rows[0].n).toBeGreaterThanOrEqual(34);
  });
});
