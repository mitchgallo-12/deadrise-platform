// Runs the real migration in an in-memory Postgres (PGlite) with a small
// stand-in for Supabase's auth schema, then checks the permission rules as
// different people would meet them.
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
grant usage on schema auth to anon, authenticated;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;
`;

const OWNER = "00000000-0000-0000-0000-00000000000a";
const OTHER_OWNER = "00000000-0000-0000-0000-00000000000b";
const SHOP_TECH = "00000000-0000-0000-0000-00000000000c";
const EDITOR = "00000000-0000-0000-0000-00000000000d";

let db: PGlite;

/** Run statements as a signed-in user (or anon), inside a transaction that is kept. */
async function as<T>(user: string | null, fn: (q: PGlite) => Promise<T>): Promise<T> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false);`);
  await db.exec(user ? "set role authenticated" : "set role anon");
  try {
    return await fn(db);
  } finally {
    await db.exec("reset role");
  }
}

async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const f of readdirSync(MIGRATIONS).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  for (const [id, email] of [
    [OWNER, "owner@example.com"],
    [OTHER_OWNER, "other@example.com"],
    [SHOP_TECH, "tech@example.com"],
    [EDITOR, "editor@example.com"],
  ]) {
    await db.query("insert into auth.users (id, email) values ($1, $2)", [id, email]);
  }
  await db.query("update public.profiles set is_editor = true where id = $1", [EDITOR]);
  await db.exec(`
    insert into public.shops (id, name, kind, town, state)
      values ('10000000-0000-0000-0000-000000000001', 'Sample Engine Shop', 'engine shop', 'Morehead City', 'NC');
    insert into public.shop_members (shop_id, user_id)
      values ('10000000-0000-0000-0000-000000000001', '${SHOP_TECH}');
  `);
}, 60_000);

describe("profiles", () => {
  it("creates a profile for each new user", async () => {
    const r = await rows("select count(*)::int as n from public.profiles");
    expect(r[0]).toEqual({ n: 4 });
  });

  it("does not let a member make themselves an editor", async () => {
    await expect(
      as(OWNER, (q) => q.query("update public.profiles set is_editor = true where id = $1", [OWNER])),
    ).rejects.toThrow();
  });
});

describe("hulls and the service log", () => {
  let hullId: string;
  let entryId: string;

  it("lets an owner register a hull and makes them its owner", async () => {
    const r = await as(OWNER, (q) =>
      q.query<{ id: string }>(
        `insert into public.hulls (name, hull_type, length_ft, year, engine_make, engine_model)
         values ('Second Wind', 'convertible', 61, 2016, 'CAT', 'C32') returning id`,
      ),
    );
    hullId = r.rows[0].id;
    const m = await rows("select role from public.hull_members where hull_id = $1 and user_id = $2", [hullId, OWNER]);
    expect(m).toEqual([{ role: "owner" }]);
  });

  it("keeps a hull weight only with its load condition", async () => {
    await as(OWNER, (q) =>
      q.query(
        "update public.hulls set displacement_lb = 68500, displacement_condition = 'half load', displacement_source = 'Builder spec sheet' where id = $1",
        [hullId],
      ),
    );
    await expect(
      as(OWNER, (q) => q.query("update public.hulls set displacement_condition = null where id = $1", [hullId])),
    ).rejects.toThrow(/hulls_displacement_condition_given/);
    await expect(
      as(OWNER, (q) => q.query("update public.hulls set displacement_lb = null, displacement_condition = null where id = $1", [hullId])),
    ).rejects.toThrow(/hulls_displacement_source_needs_weight/);
    const h = await rows("select displacement_lb, displacement_condition from public.hulls where id = $1", [hullId]);
    expect(h).toEqual([{ displacement_lb: 68500, displacement_condition: "half load" }]);
  });

  it("lets owners and editors change a registered boat's particulars, and nobody else", async () => {
    await as(OWNER, (q) =>
      q.query("insert into public.hull_members (hull_id, user_id, role) values ($1, $2, 'captain')", [hullId, SHOP_TECH]),
    );
    const update = "update public.hulls set displacement_lb = $2, displacement_condition = 'dry', engine_count = 3 where id = $1 returning id";
    // A refused update under row-level security changes nothing and returns no rows.
    const captain = await as(SHOP_TECH, (q) => q.query(update, [hullId, 50000]));
    expect(captain.rows).toHaveLength(0);
    const stranger = await as(OTHER_OWNER, (q) => q.query(update, [hullId, 51000]));
    expect(stranger.rows).toHaveLength(0);
    const editor = await as(EDITOR, (q) => q.query(update, [hullId, 52000]));
    expect(editor.rows).toHaveLength(1);
    const owner = await as(OWNER, (q) =>
      q.query(
        "update public.hulls set displacement_lb = 68500, displacement_condition = 'half load', engine_count = 2 where id = $1 returning id",
        [hullId],
      ),
    );
    expect(owner.rows).toHaveLength(1);
    const h = await rows("select displacement_lb, displacement_condition, engine_count from public.hulls where id = $1", [hullId]);
    expect(h).toEqual([{ displacement_lb: 68500, displacement_condition: "half load", engine_count: 2 }]);
    await rows("delete from public.hull_members where hull_id = $1 and user_id = $2", [hullId, SHOP_TECH]);
  });

  it("hides the hull from other owners", async () => {
    const r = await as(OTHER_OWNER, (q) => q.query("select id from public.hulls where id = $1", [hullId]));
    expect(r.rows).toHaveLength(0);
  });

  it("logs an entry against a shop as awaiting signature, whatever the client sends", async () => {
    const r = await as(OWNER, (q) =>
      q.query<{ id: string; status: string }>(
        `insert into public.service_entries (hull_id, performed_on, engine_hours, category, equipment, job, cost_usd, shop_id, status)
         values ($1, '2026-10-02', 2140, 'engine', 'CAT C32', 'Port engine 2,000-hour service', 14800,
                 '10000000-0000-0000-0000-000000000001', 'signed')
         returning id, status`,
        [hullId],
      ),
    );
    entryId = r.rows[0].id;
    expect(r.rows[0].status).toBe("awaiting_signature");
  });

  it("stops the owner from marking their own entry signed", async () => {
    await expect(
      as(OWNER, (q) => q.query("update public.service_entries set status = 'signed' where id = $1", [entryId])),
    ).rejects.toThrow(/sign_service_entry/);
  });

  it("stops someone outside the shop from signing", async () => {
    await expect(
      as(OTHER_OWNER, (q) => q.query("select public.sign_service_entry($1, true)", [entryId])),
    ).rejects.toThrow(/Only the shop/);
  });

  it("lets the shop see and sign the entry", async () => {
    const seen = await as(SHOP_TECH, (q) => q.query("select id from public.service_entries where id = $1", [entryId]));
    expect(seen.rows).toHaveLength(1);
    const r = await as(SHOP_TECH, (q) =>
      q.query<{ s: string }>("select public.sign_service_entry($1, true, 'Checked against work order') as s", [entryId]),
    );
    expect(r.rows[0].s).toBe("signed");
    const e = await rows<{ status: string; signed_by: string }>(
      "select status, signed_by from public.service_entries where id = $1",
      [entryId],
    );
    expect(e[0]).toEqual({ status: "signed", signed_by: SHOP_TECH });
  });

  it("does not let the shop see the owner's other hull details", async () => {
    const r = await as(SHOP_TECH, (q) => q.query("select id from public.hulls where id = $1", [hullId]));
    expect(r.rows).toHaveLength(0);
  });

  it("freezes a signed entry except for showing the cost to buyers", async () => {
    await expect(
      as(OWNER, (q) => q.query("update public.service_entries set cost_usd = 1 where id = $1", [entryId])),
    ).rejects.toThrow(/signed entry/);
    await as(OWNER, (q) =>
      q.query("update public.service_entries set cost_visible_to_buyers = true where id = $1", [entryId]),
    );
    const e = await rows<{ v: boolean }>("select cost_visible_to_buyers as v from public.service_entries where id = $1", [entryId]);
    expect(e[0].v).toBe(true);
  });

  it("does not let an owner delete a signed entry", async () => {
    await as(OWNER, (q) => q.query("delete from public.service_entries where id = $1", [entryId]));
    const e = await rows("select id from public.service_entries where id = $1", [entryId]);
    expect(e).toHaveLength(1);
  });
});

describe("searching signed work", () => {
  it("shows aggregates only once three signed jobs exist, and only to members", async () => {
    const hull = await as(OTHER_OWNER, (q) =>
      q.query<{ id: string }>(
        "insert into public.hulls (name, hull_type, length_ft, year) values ('Sample Two', 'convertible', 58, 2012) returning id",
      ),
    );
    const hullId = hull.rows[0].id;
    for (const cost of [25_000, 33_000]) {
      const e = await as(OTHER_OWNER, (q) =>
        q.query<{ id: string }>(
          `insert into public.service_entries (hull_id, performed_on, category, equipment, job, cost_usd, days_out_of_service, shop_id)
           values ($1, '2026-05-01', 'engine', 'CAT C32', 'Major service', $2, 9, '10000000-0000-0000-0000-000000000001')
           returning id`,
          [hullId, cost],
        ),
      );
      await as(SHOP_TECH, (q) => q.query("select public.sign_service_entry($1, true)", [e.rows[0].id]));
    }
    // With the earlier signed CAT C32 entry that makes three.
    const r = await as(OWNER, (q) =>
      q.query<{ jobs: number; cost_median: string; towns: string[] }>(
        "select jobs, cost_median, towns from public.search_signed_work('c32')",
      ),
    );
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ jobs: 3, towns: ["Morehead City"] });
    expect(Number(r.rows[0].cost_median)).toBe(25_000);

    await expect(as(null, (q) => q.query("select * from public.search_signed_work('c32')"))).rejects.toThrow();
  });
});

describe("market data", () => {
  it("keeps raw sales away from members", async () => {
    await expect(
      as(OWNER, (q) =>
        q.query(
          `insert into public.sales (hull_type, length_ft, year, sold_on, price_usd, source_name)
           values ('convertible', 61, 2016, current_date, 3000000, 'me')`,
        ),
      ),
    ).rejects.toThrow();
  });

  it("publishes ranges only once a segment has five sales", async () => {
    await as(EDITOR, async (q) => {
      for (const p of [2_700_000, 2_900_000, 3_000_000, 3_200_000]) {
        await q.query(
          `insert into public.sales (hull_type, length_ft, year, sold_on, price_usd, source_name)
           values ('convertible', 60, 2015, current_date - 30, $1, 'Sample broker')`,
          [p],
        );
      }
    });
    let seg = await as(null, (q) =>
      q.query<{ sales_count: number; median: string | null; confidence: string }>(
        "select sales_count, median, confidence from public.market_segments() where band = '56–65 ft'",
      ),
    );
    expect(seg.rows[0]).toEqual({ sales_count: 4, median: null, confidence: "insufficient" });

    await as(EDITOR, (q) =>
      q.query(
        `insert into public.sales (hull_type, length_ft, year, sold_on, price_usd, source_name)
         values ('convertible', 62, 2017, current_date - 10, 3400000, 'Sample broker')`,
      ),
    );
    seg = await as(null, (q) =>
      q.query("select sales_count, median, confidence from public.market_segments() where band = '56–65 ft'"),
    );
    expect(seg.rows[0]).toMatchObject({ sales_count: 5, confidence: "low" });
    expect(Number(seg.rows[0].median)).toBe(3_000_000);
  });
});

describe("reader costs for Soundings", () => {
  it("accepts a submission from anyone but forces it to new", async () => {
    await as(null, (q) =>
      q.query(
        "insert into public.cost_submissions (what, cost_usd, status) values ('Seakeeper 16 install', 118000, 'accepted')",
      ),
    );
    const r = await rows<{ status: string }>("select status from public.cost_submissions");
    expect(r).toEqual([{ status: "new" }]);
  });

  it("does not let the public read submissions", async () => {
    await expect(as(null, (q) => q.query("select * from public.cost_submissions"))).rejects.toThrow();
    const r = await as(OWNER, (q) => q.query("select * from public.cost_submissions"));
    expect(r.rows).toHaveLength(0);
  });
});
