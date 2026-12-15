// Member offers and "you might like", run against the real migrations in an
// in-memory Postgres, as different members would meet them.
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

const SELLER = "00000000-0000-0000-0000-0000000000a1";
const BUYER = "00000000-0000-0000-0000-0000000000a2";
const STRANGER = "00000000-0000-0000-0000-0000000000a3";
const CAPTAIN = "00000000-0000-0000-0000-0000000000a4";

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

async function hull(user: string, values: string): Promise<string> {
  const r = await as(user, (q) =>
    q.query<{ id: string }>(
      `insert into public.hulls (name, hull_type, length_ft, year, engine_make, builder_id) values ${values} returning id`,
    ),
  );
  return r.rows[0].id;
}

let builderA: string;
let builderB: string;
let sellersBoat: string;
let sellersOther: string;
let farBoat: string;
let buyersBoat: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(AUTH_STUB);
  for (const f of readdirSync(MIGRATIONS).sort()) await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  for (const id of [SELLER, BUYER, STRANGER, CAPTAIN]) await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${id}@example.com`]);

  // Members can add a builder that isn't listed yet.
  builderA = (await as(BUYER, (q) => q.query<{ id: string }>("insert into public.builders (name) values ('Builder A') returning id"))).rows[0].id;
  builderB = (await as(SELLER, (q) => q.query<{ id: string }>("insert into public.builders (name) values ('Builder B') returning id"))).rows[0].id;

  buyersBoat = await hull(BUYER, `('Marsh Hen', 'convertible', 61, 2016, 'CAT', '${builderA}')`);
  sellersBoat = await hull(SELLER, `('Tidewater', 'convertible', 58, 2014, 'CAT', '${builderA}')`);
  sellersOther = await hull(SELLER, `('Gannet', 'center console', 39, 2019, 'Mercury', '${builderB}')`);
  farBoat = await hull(SELLER, `('Big One', 'convertible', 90, 2022, 'MTU', '${builderB}')`);
  await as(SELLER, (q) => q.query("insert into public.hull_members (hull_id, user_id, role) values ($1, $2, 'captain')", [sellersBoat, CAPTAIN]));
}, 60_000);

describe("offering a boat", () => {
  it("lets only the owner offer her", async () => {
    await expect(
      as(CAPTAIN, (q) => q.query("insert into public.hull_offers (hull_id, status) values ($1, 'for sale')", [sellersBoat])),
    ).rejects.toThrow();
    await expect(
      as(STRANGER, (q) => q.query("insert into public.hull_offers (hull_id, status) values ($1, 'for sale')", [sellersBoat])),
    ).rejects.toThrow();
    await as(SELLER, (q) =>
      q.query("insert into public.hull_offers (hull_id, status, asking_usd, note) values ($1, 'for sale', 1650000, 'Fresh bottom')", [sellersBoat]),
    );
    await as(SELLER, (q) => q.query("insert into public.hull_offers (hull_id, status) values ($1, 'open to offers')", [sellersOther]));
    await as(SELLER, (q) => q.query("insert into public.hull_offers (hull_id, status) values ($1, 'for sale')", [farBoat]));
  });

  it("keeps the offer table and the hull itself private", async () => {
    const offers = await as(BUYER, (q) => q.query("select * from public.hull_offers"));
    expect(offers.rows).toHaveLength(0);
    const hulls = await as(BUYER, (q) => q.query("select id from public.hulls where id = $1", [sellersBoat]));
    expect(hulls.rows).toHaveLength(0);
  });
});

describe("you might like", () => {
  it("suggests the offered boat closest to one of mine, with the reasons", async () => {
    const r = await as(BUYER, (q) =>
      q.query<Record<string, unknown>>("select hull_id, name, builder, like_hull_name, same_builder, same_type, length_diff_pct, year_diff, same_engine, score from public.suggested_boats()"),
    );
    expect(r.rows).toEqual([
      {
        hull_id: sellersBoat,
        name: "Tidewater",
        builder: "Builder A",
        like_hull_name: "Marsh Hen",
        same_builder: true,
        same_type: true,
        length_diff_pct: 5,
        year_diff: 2,
        same_engine: true,
        score: 14,
      },
    ]);
  });

  it("leaves out boats too far off in size or kind, and my own boats", async () => {
    const mine = await as(SELLER, (q) => q.query("select hull_id from public.suggested_boats()"));
    expect(mine.rows).toHaveLength(0);
  });

  it("withholds the name when the owner asks", async () => {
    await as(SELLER, (q) => q.query("update public.hull_offers set show_name = false where hull_id = $1", [sellersBoat]));
    const r = await as(BUYER, (q) => q.query<{ name: string | null }>("select name from public.suggested_boats()"));
    expect(r.rows[0].name).toBeNull();
  });

  it("is closed to visitors who aren't signed in", async () => {
    await expect(as(null, (q) => q.query("select * from public.suggested_boats()"))).rejects.toThrow();
  });
});

describe("asking the owner", () => {
  it("delivers a question to the owner only", async () => {
    await as(BUYER, (q) =>
      q.query("insert into public.offer_inquiries (hull_id, contact, message) values ($1, 'buyer@example.com', 'Still on the original C32s?')", [sellersBoat]),
    );
    const owner = await as(SELLER, (q) => q.query<{ contact: string }>("select contact from public.offer_inquiries where hull_id = $1", [sellersBoat]));
    expect(owner.rows).toEqual([{ contact: "buyer@example.com" }]);
    const captain = await as(CAPTAIN, (q) => q.query("select * from public.offer_inquiries"));
    expect(captain.rows).toHaveLength(0);
    const stranger = await as(STRANGER, (q) => q.query("select * from public.offer_inquiries"));
    expect(stranger.rows).toHaveLength(0);
  });

  it("refuses a question about a boat that isn't offered, or about your own", async () => {
    const privateBoat = buyersBoat;
    await expect(
      as(STRANGER, (q) => q.query("insert into public.offer_inquiries (hull_id, contact, message) values ($1, 'me@example.com', 'Is she for sale?')", [privateBoat])),
    ).rejects.toThrow();
    await expect(
      as(SELLER, (q) => q.query("insert into public.offer_inquiries (hull_id, contact, message) values ($1, 'me@example.com', 'Talking to myself')", [sellersBoat])),
    ).rejects.toThrow();
  });

  it("stops suggesting a boat once she is withdrawn", async () => {
    await as(SELLER, (q) => q.query("delete from public.hull_offers where hull_id = $1", [sellersBoat]));
    const r = await as(BUYER, (q) => q.query("select hull_id from public.suggested_boats()"));
    expect(r.rows).toHaveLength(0);
  });
});
