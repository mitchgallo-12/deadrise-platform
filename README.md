# Deadrise platform

The working side of Deadrise, A Maritime Journal. Owners and captains keep a
log of their boats, the shops that do the work sign each entry, readers send
in what they paid, and editors record sold figures that brokers agree to share.
The market ranges in Chart are built from those sales.

This is the **collect-by-hand phase** from the platform plan: real accounts,
real storage and real permissions, with data entered through forms and broker
spreadsheets rather than automated feeds. Nothing scrapes listing sites.

## What it does

| Page | Who | What |
| --- | --- | --- |
| `/marina` | Owners, captains | Register a boat, keep its service log, choose whether buyers see each cost |
| `/shop` | Yards, engine shops, surveyors | Sign or decline the entries that name their shop |
| `/search` | Members | What signed jobs cost, by engine or equipment, shown only as aggregates of three or more jobs |
| `/market` | Anyone | Middle-half price ranges by type and length, withheld below five sales, with a confidence label |
| `/submit` | Anyone | Send a cost for Soundings, no account needed |
| `/editor` | Editors | Review reader costs, record sales, import a broker CSV, track listings and price changes |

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
2. **Create the tables.** Either paste
   `supabase/migrations/20261214000000_init.sql` into the SQL editor and run it, or
   with the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link`
   then `supabase db push`.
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

## Broker spreadsheets

`/editor` imports a CSV of sold boats. It needs the sale date, price, length and
year, and reads type, builder and engine hours when they are present. Common
broker headings ("Close Date", "Sold Price", "LOA", "Year Built", "Style") are
recognised, and money such as `$1,240,000`, `1.24M` or `1240k` is cleaned up. If
any row can't be read, nothing is imported unless the editor chooses to skip the
bad rows. `samples/broker-sales-sample.csv` has invented rows for trying it.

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
