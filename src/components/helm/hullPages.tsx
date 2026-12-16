// Hull pages: the public Coast Guard register of Carolina hulls, one page per
// vessel, with the YachtWorld listings an editor has matched to it by hand.
//
// YachtWorld is only ever a link out. Nothing on these pages is fetched from,
// copied from or stored from a listing: no price, photo or description.
import Link from "next/link";
import { hullPage, hullRegister, REGISTER_SORTS, type HullPage, type ListingLinkRow, type RegisterSort } from "@/lib/helm/data";
import { helmHref } from "@/lib/helm/href";
import { yachtWorldSearches } from "@/lib/listings/links";
import { FIELD_LABELS, type UscgField } from "@/lib/uscg/record";
import { fmtDate } from "./format";
import type { DrawerContent, DrawerParams } from "./drawers";

const SORT_LABELS: Record<RegisterSort, string> = { name: "Name", year: "Newest first", length: "Longest first", builder: "Builder" };

/** "1987" and "50" from the record, or null. */
const num = (v: string | undefined) => (v && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null);

export async function registerDrawer(sp: DrawerParams): Promise<DrawerContent> {
  const sort = (REGISTER_SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as RegisterSort) : "name";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const listed = sp.listed === "1";
  const { rows, total, builders, error } = await hullRegister({ q: sp.q, builder: sp.builder, listed, sort, page });
  const pages = Math.max(1, Math.ceil(total / 50));
  const keep = { panel: "hulls" as const, q: sp.q, builder: sp.builder, listed: listed ? "1" : undefined, sort: sort === "name" ? undefined : sort };

  return {
    kicker: "Coast Guard register",
    title: "Carolina hulls",
    body: (
      <>
        {error && <p className="flash">{error}</p>}
        <p className="soft">
          Every Carolina-built sportfisherman we hold from the Coast Guard&apos;s documented-vessel records, one page each. Where a
          boat is listed for sale on YachtWorld, her page links to the listing.
        </p>
        <form action="/" className="grid register-filter">
          <input type="hidden" name="panel" value="hulls" />
          <label>Name, official number or HIN<input name="q" defaultValue={sp.q} /></label>
          <label>
            Builder
            <select name="builder" defaultValue={sp.builder ?? ""}>
              <option value="">Any builder</option>
              {builders.map((b) => (
                <option key={b.builder} value={b.builder}>{b.builder} ({b.vessels})</option>
              ))}
            </select>
          </label>
          <label>
            Order
            <select name="sort" defaultValue={sort}>
              {REGISTER_SORTS.map((s) => <option key={s} value={s}>{SORT_LABELS[s]}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" name="listed" value="1" defaultChecked={listed} /> Listed on YachtWorld</label>
          <div><button type="submit">Show</button></div>
        </form>

        <h3>{sp.builder ?? "All builders"} <span className="count">{total}</span></h3>
        {rows.length === 0 ? (
          <p className="empty">No hull in the register matches that.</p>
        ) : (
          <div className="scroll">
            <table className="register">
              <thead>
                <tr><th>Name</th><th>Builder</th><th className="n">Built</th><th className="n">Length</th><th>Hailing port</th><th><span className="sr">YachtWorld</span></th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.official_number}>
                    <td><Link href={helmHref({ panel: "vessel", on: r.official_number })} scroll={false}>{r.vessel_name ?? "(no name on file)"}</Link></td>
                    <td>{r.builder ?? "–"}</td>
                    <td className="n data">{r.year_built ?? "–"}</td>
                    <td className="n data">{r.length_ft != null ? `${r.length_ft} ft` : "–"}</td>
                    <td>{r.hailing_port ?? "–"}</td>
                    <td>{r.listings > 0 && <span className="tag" title="Listed on YachtWorld">Listed</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="row pager" aria-label="Pages">
            {page > 1 && <Link className="btn-ghost" href={helmHref({ ...keep, page: String(page - 1) })} scroll={false}>Previous</Link>}
            <span className="note">Page {page} of {pages}</span>
            {page < pages && <Link className="btn-ghost" href={helmHref({ ...keep, page: String(page + 1) })} scroll={false}>Next</Link>}
          </nav>
        )}
        <p className="note">
          Documented vessels only: boats registered with a state, and owners, are not in this register. Builders marked
          &ldquo;inferred from HIN&rdquo; are read from the hull identification number because the Coast Guard record names none.
        </p>
      </>
    ),
  };
}

const SPEC_FIELDS: UscgField[] = [
  "builder", "place_built", "year_built", "length_ft", "breadth_ft", "depth_ft", "hull_material",
  "gross_tons", "net_tons", "hin", "official_number", "service_type", "service_subtype", "status",
];

const MATCH_LABELS: Record<ListingLinkRow["match"], string> = {
  strong: "Her listing. Name, year and length agree.",
  likely: "Very likely her. Year and length agree, and no other hull fits as well.",
  possible: "Could be her. The listing gives no name, and other hulls fit too.",
};

export async function vesselDrawer(sp: DrawerParams): Promise<DrawerContent> {
  const p = sp.on ? await hullPage(sp.on) : null;
  if (!p) {
    return {
      title: "Not found",
      body: (
        <>
          <p className="empty">No hull in the register has that official number.</p>
          <Link className="btn-ghost" href={helmHref({ panel: "hulls" })} scroll={false}>All Carolina hulls</Link>
        </>
      ),
    };
  }
  return { kicker: `Coast Guard register · O.N. ${p.official_number}`, title: value(p, "vessel_name") ?? "(no name on file)", body: <VesselPage p={p} /> };
}

const value = (p: HullPage, f: UscgField) => p.values.find((v) => v.field === f)?.value;

function VesselPage({ p }: { p: HullPage }) {
  const year = num(value(p, "year_built"));
  const length = num(value(p, "length_ft"));
  const builder = value(p, "builder");
  const port = value(p, "hailing_port");
  const confirmed = p.values.reduce((d, v) => (v.last_seen_at > d ? v.last_seen_at : d), "");
  const sources = [...new Set(p.values.map((v) => v.source_ref))];
  const sure = p.listings.filter((l) => l.match !== "possible");
  const maybe = p.listings.filter((l) => l.match === "possible");
  const formerly = p.changes.filter((c) => c.field === "vessel_name");
  const moved = p.changes.filter((c) => c.field === "hailing_port");

  return (
    <>
      <div className="strip">
        <dl className="readings">
          <div><dt>Built</dt><dd className="data">{year ?? "–"}</dd></div>
          <div><dt>Registered length</dt><dd className="data">{length != null ? `${length} ft` : "–"}</dd></div>
          <div><dt>Builder</dt><dd>{builder ?? "–"}</dd></div>
          <div><dt>Hailing port</dt><dd>{port ?? "–"}</dd></div>
        </dl>
      </div>

      {sure.length > 0 && (
        <section className="listing-callout" aria-label="For sale">
          <div className="kicker">For sale on YachtWorld</div>
          <ListingLinks links={sure} />
        </section>
      )}

      <section className="specs" aria-label="Coast Guard record">
        <dl>
          {SPEC_FIELDS.flatMap((f) =>
            p.values.filter((v) => v.field === f).map((v) => (
              <div key={`${f}-${v.value}`}>
                <dt>{FIELD_LABELS[f]}{f === "gross_tons" || f === "net_tons" ? "*" : ""}</dt>
                <dd className={["hin", "official_number", "length_ft", "breadth_ft", "depth_ft", "gross_tons", "net_tons", "year_built"].includes(f) ? "data" : undefined}>{v.value}</dd>
              </div>
            )),
          )}
        </dl>
        <p className="specs-foot">
          Registered length, breadth and depth are the Coast Guard&apos;s measurements, not length overall.
          {(value(p, "gross_tons") || value(p, "net_tons")) && " *Tonnage is a measure of enclosed volume, not weight."}
        </p>
        <p className="specs-foot">From {sources.join("; ")}. Last confirmed {fmtDate(confirmed)}.</p>
      </section>

      {(formerly.length > 0 || moved.length > 0) && (
        <>
          <h3>Since we first saw her</h3>
          <ul className="history">
            {[...formerly, ...moved].map((c, i) => (
              <li key={i}>
                <span className="data">{fmtDate(c.changed_by)}</span> {c.field === "vessel_name" ? "Renamed" : "Hailing port"} {c.old_value} → {c.new_value}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>On YachtWorld</h3>
      {sure.length === 0 && maybe.length === 0 && <p className="soft">No YachtWorld listing matched to her when we last checked.</p>}
      {maybe.length > 0 && (
        <>
          <p className="soft">These listings could be her. We could not confirm it from what the listing shows.</p>
          <ListingLinks links={maybe} />
        </>
      )}
      {year != null && length != null && (
        <div className="outbound">
          <span className="note">Boats like her on YachtWorld</span>
          <ul className="chips">
            {yachtWorldSearches({ builder: null, hull_type: "other", length_ft: length, year }).map((l) => (
              <li key={l.href}><a href={l.href} target="_blank" rel="noopener noreferrer">{l.label} ↗</a></li>
            ))}
          </ul>
        </div>
      )}
      <p className="note">
        Listings belong to YachtWorld and the brokers who post them; price and details are on their pages. A listing can close
        or sell without notice.
      </p>
      <Link className="btn-ghost" href={helmHref({ panel: "hulls" })} scroll={false}>All Carolina hulls</Link>
    </>
  );
}

function ListingLinks({ links }: { links: ListingLinkRow[] }) {
  return (
    <ul className="listing-links">
      {links.map((l) => (
        <li key={l.url}>
          <a href={l.url} target="_blank" rel="noopener noreferrer">View the listing on YachtWorld ↗</a>
          <span className="note">{MATCH_LABELS[l.match]} Checked {fmtDate(l.checked_on)}.</span>
        </li>
      ))}
    </ul>
  );
}
