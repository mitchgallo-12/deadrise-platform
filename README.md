# Deadrise platform

The working side of Deadrise, A Maritime Journal. Owners and captains keep a
log of their boats, the shops that do the work sign each entry, readers send
in what they paid, and editors record sold figures that brokers agree to share.
The market ranges in Chart are built from those sales.

This is the **collect-by-hand phase** from the platform plan: real accounts,
real storage and real permissions, with data entered through forms and broker
spreadsheets rather than automated feeds. Nothing scrapes listing sites.

## What it does

The site is one screen, laid out like a helm. Everything a member needs is on
the console at a glance: their boats with a dial for how much of each log the
shops have signed, the market ranges as bars on one scale, the log search,
Soundings, and the shop and editor desks for those who have them. A boat's card
turns over, like a page, to show her latest work; click a row to see a
little more in place; double-click it, or press Open, and
its detail comes up in a drawer beside the console. Esc puts the drawer away
and `/` jumps to the log search.

Each drawer has its own address (`/?panel=hull&id=…`), so it can be linked to,
refreshed and closed with Back. The old page addresses redirect to their drawer.

| Drawer | Who | What |
| --- | --- | --- |
| `hull` | Owners, captains | The owner's brief, the builder's answer and what changed from the yard's last hull; one boat's service log, Coast Guard record and the form to log work; choose whether buyers see each cost |
| `register` | Owners, captains | Register a boat |
| `shop` | Yards, engine shops, surveyors | Sign or decline the entries that name their shop |
| `search` | Members | What signed jobs cost, by engine or equipment, shown only as aggregates of three or more jobs |
| `market` | Anyone | Middle-half price ranges by type and length, withheld below five sales, with a confidence label |
| `soundings` | Anyone | Send a cost for Soundings, no account needed |
| `editor` | Editors | Review reader costs, record sales, import a broker CSV, track listings and price changes |
| `uscg` | Editors | Look up documented vessels in the Coast Guard's PSIX service, watch them weekly, link them to Marina hulls |
| `signin` | Anyone | Email-link sign-in |
| `hulls` | Anyone | The Coast Guard register: every documented Carolina hull we hold, filtered by builder, name, official number or HIN, or to boats listed on YachtWorld |
| `vessel` | Anyone | One hull's page (`/?panel=vessel&on=<official number>`): her public Coast Guard record, renames, and links to YachtWorld listings an editor matched to her |
| `likes` | Members | You might like: boats other members have offered that resemble yours, a way to message their owners, and YachtWorld searches for boats like each of yours |

### Trying it without a database

`DEADRISE_SAMPLE=1 npm run dev` runs the helm on invented sample data, signed in
as an owner who is also a shop and an editor. `DEADRISE_SAMPLE=visitor` shows
what someone who has not signed in sees. Nothing can be saved in sample mode.
Never set it on the live site.

## How the data is protected

Permissions live in the database as row-level security, so they hold whatever
the website does. The rules are tested in `tests/db.test.ts`.

- A boat and its log are visible only to its owners and captains, and to editors.
- A shop sees only the entries that name it, and nothing else about the boat.
- An entry naming a shop starts as *waiting for the shop*. Only a member of that
  shop can sign it, through `sign_service_entry()`. Nobody can create or edit an
  entry into the signed state directly.
- A signed entry is frozen. The owner can still choose whether buyers see the cost.
- Raw sales and listings, including which broker supplied them, are editors only.
  The public sees aggregates from `market_segments()`.
- Anyone can send a reader cost; only editors can read them.

## Set it up

1. **Create a Supabase project** at [supabase.com](https://supabase.com). The
   free tier is enough for this phase.
2. **Create the tables.** Either paste each file in `supabase/migrations/` into
   the SQL editor and run them in filename order, or with the
   [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link` then
   `supabase db push`.
3. **Set up sign-in.** In Authentication > URL Configuration, set the Site URL to
   where the site will run and add `<site>/auth/callback` as a redirect URL.
   Email sign-in links are on by default.
4. **Configure the app.** Copy `.env.example` to `.env.local` and fill in the
   project URL and anon key from Settings > API.
5. **Run it.** `npm install`, then `npm run dev`, and open http://localhost:3000.
6. **Make yourself an editor.** Sign in once, then in the SQL editor:
   ```sql
   update public.profiles set is_editor = true
   where id = (select id from auth.users where email = 'you@example.com');
   ```
7. **Link a shop.** When a yard agrees to sign entries, add the person who will sign:
   ```sql
   insert into public.shop_members (shop_id, user_id)
   select s.id, u.id from public.shops s, auth.users u
   where s.name = 'Shop name' and u.email = 'person@shop.com';
   ```

To put it online, import the repository into [Vercel](https://vercel.com), add
the three variables from `.env.example`, and set `NEXT_PUBLIC_SITE_URL` to the
live address.

## You might like

An owner can offer a boat from her drawer, as *for sale* or *open to offers*,
with an optional asking price and note. Until then she stays private. Once
offered, members whose own boats resemble her see her builder, size, year,
engines, home port, asking price and note (her name too, unless the owner
withholds it), never her log or Coast Guard record. They can send the owner a
message with a way to reach them; the owner sees it in her drawer.

Matching happens in `suggested_boats()`: each offered boat is paired with the
member's boat it is closest to, scored on builder, type, length, year and
engine make. The words for why are in `src/lib/listings/suggest.ts`.

**Nothing is taken from listing sites.** Boats Group's terms (YachtWorld, Boat
Trader, boats.com) forbid copying or monitoring their listings by automated or
manual means, and their robots.txt bars marine search engines. So the site only
builds plain links to YachtWorld's own search pages, filtered to the builder,
type, length and year of each boat in the Marina (`src/lib/listings/links.ts`).
Nothing is fetched or stored from them. Showing other sites' listings needs a
licence (Boats Group's inventory API) or brokers sending their own feeds.

## Broker spreadsheets

`/editor` imports a CSV of sold boats. It needs the sale date, price, length and
year, and reads type, builder and engine hours when they are present. Common
broker headings ("Close Date", "Sold Price", "LOA", "Year Built", "Style") are
recognised, and money such as `$1,240,000`, `1.24M` or `1240k` is cleaned up. If
any row can't be read, nothing is imported unless the editor chooses to skip the
bad rows. `samples/broker-sales-sample.csv` has invented rows for trying it.

## USCG vessel records

Public Coast Guard documentation data, kept beside the hulls members register,
so editors can build a map of known hulls and how they have changed hands.

### Sources

| Source | What it is | How we get it |
| --- | --- | --- |
| **PSIX** (Port State Information Exchange) | The Coast Guard's public, weekly snapshot of its MISLE vessel data | SOAP web service at `cgmix.uscg.mil/xml/PSIXData.asmx`, no key. One vessel at a time. We hold ourselves to one request a second; no limit is published. |
| **MVUS** (Merchant Vessels of the United States) | Every vessel with a valid Certificate of Documentation, recreational included, published a few times a year | Download the tab-delimited text release from dco.uscg.mil and run the script below. |

Nothing scrapes the search pages.

### What the data includes, and what it does not

- **Has:** name, official number, HIN, call sign, service type (recreational,
  commercial fishing, charter and so on), status, year built, registered length,
  breadth and depth, tonnage, and the certificates of documentation with issue
  and expiry dates. MVUS is expected to add builder, place built, hull material,
  hailing port and the managing owner when that owner is a business. Its
  column layout could not be checked while this was written: the import prints
  which columns each release actually has.
- **Does not have:** owner history. Both sources are snapshots. The history here
  builds up from the first import: each change between imports (a rename, a new
  hailing port, a new managing owner) is kept with its date. Earlier history
  needs an abstract of title from the National Vessel Documentation Center,
  which is a paid request per vessel.
- **Does not have:** person owners. Since June 2017 MVUS carries no person names
  or addresses; a boat owned by a person shows no owner. PSIX shows no owners at all.
- **Does not have:** state-registered boats. Most boats are registered with a
  state, not documented. Documentation is optional for recreational boats,
  so some custom sportfish will not appear, and the state registers are not
  part of this.
- **Does not have:** the builder's own hull number. HIN is the reliable key.
- **Length is registered length**, measured for documentation, usually well
  short of the length a builder quotes. Do not mix it with length overall.

### How it is stored

- `uscg_vessels`: one row per vessel, keyed by official number, PSIX id and HIN,
  and linked to a Marina hull when the HIN or official number matches exactly
  one hull (or an editor links it by hand).
- `uscg_observations`: every value with its source, a reference (`PSIX VesselID
  123456`, `MVUS release 2026-05 (file)`), when it was first seen and when it was
  last confirmed. Same value again: the confirmation date moves. New value: a new row.
- `uscg_current` and `uscg_changes`: the latest values, and every value that
  replaced an earlier one.
- `uscg_import_runs`: who or what ran each import, and what it found.

All of it is editors only. Owners and captains see their own hull's current
Coast Guard values on its Marina page through `hull_uscg_record()`, without the
managing owner. The import keeps only the fields listed in `uscg_fields()`;
address and person-name columns are never read, even if mapped by hand.

### Running imports

From the editor desk, `/editor/uscg`: search PSIX by HIN, official number or
name, then *Import and watch*.

From the command line (needs `SUPABASE_SERVICE_ROLE_KEY` in `.env.local` or the
environment; it bypasses row-level security, so never put it in the website's
settings):

```
npm run uscg -- psix --hin SMP61012K516
npm run uscg -- mvus ./vessels.txt --release 2026-05 --state NC,SC,VA \
  --min-length 35 --max-length 95 --service recreational --dry-run
npm run uscg -- refresh
```

`mvus` prints which columns it used and which it did not read. Column names
have changed between releases: check them against the release's ReadMe, and add
any it missed with `--map "Their Heading=field"`. Run with `--dry-run` first.
`samples/mvus-sample.txt` has invented rows for trying it.

**Weekly refresh.** `.github/workflows/uscg-refresh.yml` re-fetches every watched
vessel from PSIX on Tuesdays. Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
as repository secrets (Settings > Secrets and variables > Actions) to turn it
on; until then it does nothing. It can also be run by hand from the Actions tab.

## Development

```
npm test          # database permission tests (in-memory Postgres) and library tests
npm run typecheck
npm run build
```

The database tests run the real migration in [PGlite](https://pglite.dev) with
a small stand-in for Supabase's auth schema, then act as owners, shop staff,
editors and the public.

## Not built yet

- Read-only hull record links an owner can send to a buyer
- Inviting a captain to a boat by email
- Value range for a single hull, and the engine-hours ladder on the market page
  (the calculation is in `src/lib/valuation.ts` and tested; it needs a way to
  publish it without exposing individual sales)
- Crew board, broker partner logins, and the boat-and-slip marketplace

## Hull pages and YachtWorld links

Anyone can browse the Coast Guard register and open a page for each hull. The
public reads it through `hull_register()` and `hull_page()`, which return only
the fields in `uscg_public_fields()`: never the managing owner, certificates or
call sign. The Coast Guard tables themselves stay editors only.

Where an editor has matched a hull to a YachtWorld listing by hand, her page
links to it. We keep the listing address, how sure the match is and the day it
was checked, and nothing else: no price, location, photo or text, and nothing is
fetched from YachtWorld. To load a new round of matches from the editor's
spreadsheet:

```sh
npm run listing-links -- ./yachtworld-hull-matches.csv --checked 2026-12-15 > links.sql
```

The script reads only the `official_number`, `listing_url` and `match` columns
and writes an insert that is safe to run twice. Paste it into the SQL editor.
