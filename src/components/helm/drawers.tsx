// What each drawer holds. Every one is rendered on the server from the query
// string, so a drawer can be linked to, refreshed and closed with Back.

import Link from "next/link";
import { addListing, addPriceChange, addSale, importBrokerFile, reviewSubmission } from "@/app/editor/actions";
import { linkHull, setWatch, trackPsixVessel } from "@/app/editor/uscg/actions";
import { addEntry, addHull, askAboutBoat, dismissInquiry, setBuilder, setCostVisible, setOffer, updateHull, withdrawOffer } from "@/app/marina/actions";
import { signEntry } from "@/app/shop/actions";
import { sendCost } from "@/app/submit/actions";
import { VERIFICATIONS } from "@/lib/brokerCsv";
import { editorDesk, hullDetail, market, searchLog, shopQueue, uscgDesk, type HullBasics, type HullOffer, type Inquiry, type Overview } from "@/lib/helm/data";
import { helmHref, type Panel } from "@/lib/helm/href";
import { OFFER_STATUSES } from "@/lib/forms";
import { yachtWorldSearches } from "@/lib/listings/links";
import { suggestionReasons, type Suggestion } from "@/lib/listings/suggest";
import { summariseLog } from "@/lib/helm/summary";
import { displacementFootnote, formatDisplacement, LOAD_CONDITION_LABELS, LOAD_CONDITIONS } from "@/lib/hullWeight";
import { HULL_TYPES, JOB_CATEGORIES, SHOP_KINDS } from "@/lib/segments";
import { FIELD_LABELS, type UscgField } from "@/lib/uscg/record";
import { formatUsd } from "@/lib/valuation";
import { CONFIDENCE, RangeAxis, RangeBar, SignedDial, StatusLight } from "./gauges";
import { fmtDate, fmtHours, hullSpec, today } from "./format";
import { SignInForm } from "./SignIn";
import { registerDrawer as hullRegisterDrawer, vesselDrawer } from "./hullPages";

export type DrawerParams = Record<string, string | undefined>;
export type DrawerContent = { kicker?: string; title: string; body: React.ReactNode };

const Flash = ({ msg }: { msg?: string }) => (msg ? <p className="flash" role="status">{msg}</p> : null);

function needsAccount(next: string, what: string): DrawerContent {
  return {
    kicker: "Members",
    title: "Sign in first",
    body: (
      <>
        <p className="soft">{what} We send a one-time link to your email, and there is no password to keep.</p>
        <SignInForm next={next} />
      </>
    ),
  };
}

export async function drawerFor(panel: Panel, sp: DrawerParams, o: Overview): Promise<DrawerContent> {
  const here = helmHref({ ...sp, panel, msg: undefined, sent: undefined, error: undefined });
  switch (panel) {
    case "hull":
      return hullDrawer(sp, o, here);
    case "register":
      return o.user ? registerDrawer(sp) : needsAccount(here, "Boats are kept in the Marina, under your account.");
    case "market":
      return marketDrawer(sp);
    case "search":
      return searchDrawer(sp, here);
    case "soundings":
      return soundingsDrawer(sp);
    case "shop":
      return shopDrawer(sp, here);
    case "editor":
      return editorDrawer(sp);
    case "uscg":
      return uscgDrawer(sp);
    case "signin":
      return signinDrawer(sp, o);
    case "likes":
      return o.user ? likesDrawer(sp, o) : needsAccount(here, "Suggestions are drawn from the boats in your Marina.");
    case "hulls":
      return hullRegisterDrawer(sp);
    case "vessel":
      return vesselDrawer(sp);
  }
}

/* ---------- The Marina ---------- */

/** Builder's figures, spec-sheet style: weight carries an asterisk and its load condition sits underneath. */
function HullSpecs({ hull }: { hull: HullBasics }) {
  const weight = {
    displacement_lb: hull.displacement_lb ?? null,
    displacement_condition: hull.displacement_condition ?? null,
    displacement_source: hull.displacement_source ?? null,
  };
  const shown = formatDisplacement(weight);
  const rows: [string, string][] = [
    ...(hull.builder ? ([["Builder", hull.builder]] as [string, string][]) : []),
    ["Length", `${hull.length_ft} ft`],
    ["Year", String(hull.year)],
    ...(shown ? ([["Displacement", shown]] as [string, string][]) : []),
    ...(hull.builder_hull_no ? ([["Hull number", hull.builder_hull_no]] as [string, string][]) : []),
    ...(hull.hin ? ([["HIN", hull.hin]] as [string, string][]) : []),
    ...(hull.equipment?.length ? ([["Aboard", hull.equipment.join(", ")]] as [string, string][]) : []),
  ];
  const foot = displacementFootnote(weight);
  return (
    <section className="specs" aria-label="Specifications">
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className={k === "Displacement" || k === "HIN" ? "data" : undefined}>{v}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className="specs-foot">{foot}</p>}
    </section>
  );
}

/** The owner's brief, the builder's answer and what changed from the last hull. */
function BriefAndBuild({ hull }: { hull: HullBasics }) {
  const parts = [
    ["The brief", hull.brief],
    ["The builder's answer", hull.answer],
    ["From the last build", hull.from_last_build],
  ].filter((p): p is [string, string] => !!p[1]);
  if (!parts.length) return null;
  return (
    <section className="brief" aria-label="The brief and the build">
      {parts.map(([k, v]) => (
        <div key={k}>
          <span className="eyebrow">{k}</span>
          <p>{v}</p>
        </div>
      ))}
    </section>
  );
}

async function hullDrawer(sp: DrawerParams, o: Overview, here: string): Promise<DrawerContent> {
  if (!o.user) return needsAccount(here, "A boat's log is kept for its owners and captains.");
  const d = sp.id ? await hullDetail(sp.id) : null;
  if (!d) return { title: "Not found", body: <p className="empty">That boat is not in your Marina, or the link has changed.</p> };
  const { hull, entries, shops, uscg, isOwner, offer, inquiries, builders } = d;
  const s = summariseLog(entries);
  const add = addEntry.bind(null, hull.id);
  // The database lets owners and editors change a boat; captains keep the log.
  const canEdit = isOwner || o.isEditor;

  return {
    kicker: hullSpec(hull),
    title: hull.name,
    body: (
      <>
        <Flash msg={sp.msg} />
        <div className="strip">
          <SignedDial signed={s.signed} jobs={s.jobs} />
          <dl className="readings">
            <div><dt>Engine hours</dt><dd className="data">{fmtHours(s.hours)}</dd></div>
            <div><dt>Last work</dt><dd>{fmtDate(s.lastOn)}</dd></div>
            <div><dt>Logged spend</dt><dd className="data">{formatUsd(s.spend)}</dd></div>
            <div><dt>Waiting for a shop</dt><dd className="data">{s.waiting}</dd></div>
          </dl>
        </div>
        <BriefAndBuild hull={hull} />
        <HullSpecs hull={hull} />
        {canEdit ? (
          <details className="fold" open={sp.edit === "1"}>
            <summary>{hull.displacement_lb == null ? "Add her weight and particulars" : "Edit her particulars"}</summary>
            <form action={updateHull.bind(null, hull.id)} className="grid">
              <HullFields hull={hull} builders={builders} />
              <div><button type="submit">Save</button></div>
              <p className="note full">Clear a field to remove it. Her service log and Coast Guard record are not changed here.</p>
            </form>
          </details>
        ) : (
          hull.displacement_lb == null && <p className="note">Her owners can add her weight and other particulars.</p>
        )}

        <h3>Service log</h3>
        {entries.length === 0 ? (
          <p className="empty">Nothing logged yet. Start with the most recent survey or major service.</p>
        ) : (
          <ol className="log">
            {entries.map((e) => (
              <li key={e.id}>
                <details>
                  <summary>
                    <span className="log-date data">{fmtDate(e.performed_on)}</span>
                    <span className="log-job">{e.job}</span>
                    <StatusLight status={e.status} />
                    <span className="log-cost data">{formatUsd(e.cost_usd)}</span>
                  </summary>
                  <dl className="log-detail">
                    <div><dt>Engine hours</dt><dd className="data">{fmtHours(e.engine_hours)}</dd></div>
                    <div><dt>Category</dt><dd>{e.category}</dd></div>
                    {e.equipment && <div><dt>Worked on</dt><dd>{e.equipment}</dd></div>}
                    <div><dt>Done by</dt><dd>{e.shop ?? "Owner or captain"}</dd></div>
                    {e.parts && <div><dt>Parts</dt><dd>{e.parts}</dd></div>}
                    {e.shop_note && <div><dt>Shop note</dt><dd>{e.shop_note}</dd></div>}
                    <div>
                      <dt>Cost to buyers</dt>
                      <dd>
                        <form action={setCostVisible.bind(null, hull.id, e.id, !e.cost_visible_to_buyers)} className="row">
                          {e.cost_visible_to_buyers ? "Shown" : "Hidden"}
                          <button className="ghost small" type="submit">{e.cost_visible_to_buyers ? "Hide it" : "Show it"}</button>
                        </form>
                      </dd>
                    </div>
                  </dl>
                </details>
              </li>
            ))}
          </ol>
        )}

        <details className="fold" open={!!sp.msg && !sp.msg.startsWith("Logged")}>
          <summary>Log work</summary>
          <form action={add} className="grid">
            <label>Date<input name="performed_on" type="date" defaultValue={today()} required /></label>
            <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
            <label>
              Category
              <select name="category" defaultValue="engine">
                {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label>What was worked on<input name="equipment" placeholder="CAT C32, Seakeeper 16" /></label>
            <label className="full">Work done<textarea name="job" required minLength={3} /></label>
            <label>Parts<input name="parts" /></label>
            <label>Cost, $<input name="cost_usd" inputMode="decimal" /></label>
            <label>Days out of service<input name="days_out_of_service" inputMode="numeric" /></label>
            <label>
              Done by
              <select name="shop_id" defaultValue="none">
                <option value="none">Owner or captain</option>
                {shops.map((x) => (
                  <option key={x.id} value={x.id}>{x.name}{x.town ? `, ${x.town}` : ""}</option>
                ))}
                <option value="new">A shop not in this list</option>
              </select>
            </label>
            <fieldset className="full">
              <legend className="note">Only if the shop is not in the list</legend>
              <div className="grid">
                <label>Shop name<input name="new_shop_name" /></label>
                <label>
                  Kind
                  <select name="new_shop_kind" defaultValue="yard">
                    {SHOP_KINDS.map((k) => <option key={k}>{k}</option>)}
                  </select>
                </label>
                <label>Town<input name="new_shop_town" /></label>
                <label>State<input name="new_shop_state" maxLength={2} placeholder="NC" /></label>
              </div>
            </fieldset>
            <div><button type="submit">Log it</button></div>
            <p className="note full">
              Name a shop and the entry waits for that shop to sign it. A signed entry is fixed, though you still choose whether buyers see the cost.
            </p>
          </form>
        </details>

        <h3>Offering her</h3>
        {isOwner ? (
          <OfferSection hullId={hull.id} builder={hull.builder ?? null} offer={offer} inquiries={inquiries} builders={builders} />
        ) : (
          <p className="soft">Only her owners can offer her to other members.</p>
        )}
        <YachtWorldLinks hull={hull} />

        {uscg.length > 0 && (
          <>
            <h3>Coast Guard documentation</h3>
            <dl className="record">
              {uscg.map((r) => (
                <div key={`${r.field}-${r.value}`}>
                  <dt>{FIELD_LABELS[r.field]}</dt>
                  <dd className="data">{r.value}</dd>
                  <dd className="note">{r.source_ref}, last confirmed {fmtDate(r.last_seen_at)}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </>
    ),
  };
}

/**
 * The particulars of a boat, shared by Register and Edit. Given a hull, each
 * field starts from what is saved, so an edit changes only what is touched.
 */
function HullFields({ hull, builders }: { hull?: HullBasics; builders?: string[] }) {
  const listId = builders ? "hull-builder-list" : undefined;
  return (
    <>
      <label>Name<input name="name" required maxLength={80} defaultValue={hull?.name} /></label>
      <label>
        Type
        <select name="hull_type" defaultValue={hull?.hull_type ?? "convertible"}>
          {HULL_TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <label>Builder<input name="builder" maxLength={80} placeholder="Jarrett Bay" list={listId} defaultValue={hull?.builder ?? ""} /></label>
      {builders && listId && <BuilderList id={listId} builders={builders} />}
      <label>Length, ft<input name="length_ft" type="number" step="0.1" min={10} max={300} required defaultValue={hull?.length_ft} /></label>
      <label>Year<input name="year" type="number" min={1900} max={2100} required defaultValue={hull?.year} /></label>
      <label>Engine make<input name="engine_make" placeholder="CAT" defaultValue={hull?.engine_make ?? ""} /></label>
      <label>Engine model<input name="engine_model" placeholder="C32" defaultValue={hull?.engine_model ?? ""} /></label>
      <label>Engines<input name="engine_count" type="number" min={0} max={6} defaultValue={hull?.engine_count ?? 2} /></label>
      <label>Home port<input name="home_port" placeholder="Beaufort, NC" defaultValue={hull?.home_port ?? ""} /></label>
      <label className="full">Equipment, comma separated<input name="equipment" placeholder="Seakeeper 16, tower" defaultValue={hull?.equipment?.join(", ") ?? ""} /></label>
      <label>HIN<input name="hin" maxLength={20} defaultValue={hull?.hin ?? ""} /></label>
      <label>Builder hull number<input name="builder_hull_no" maxLength={20} defaultValue={hull?.builder_hull_no ?? ""} /></label>
      <fieldset className="full">
        <legend className="note">The brief and the build, in your words and the builder&apos;s. Each shows on the back of her card.</legend>
        <div className="grid">
          <label className="full">The brief: where she runs, what she is for, who is aboard<textarea name="brief" maxLength={600} placeholder="Run to the Stream out of Beaufort Inlet before dawn, fish four in a head sea, come home dry." defaultValue={hull?.brief ?? ""} /></label>
          <label className="full">The builder&apos;s answer: how the boat meets it<textarea name="answer" maxLength={600} placeholder="More flare forward and a finer entry, so she parts a head sea and throws it wide." defaultValue={hull?.answer ?? ""} /></label>
          <label className="full">From the last build: what the yard changed from the hull before, and what stayed<textarea name="from_last_build" maxLength={600} placeholder="Hull 06 rolled at trolling speed, so 07 carries the gyro from the start and a wider chine aft." defaultValue={hull?.from_last_build ?? ""} /></label>
        </div>
      </fieldset>
      <fieldset className="full">
        <legend className="note">Weight, as the builder states it. Leave blank if you don&apos;t have the spec sheet.</legend>
        <div className="grid">
          <label>Displacement, lb<input name="displacement_lb" inputMode="numeric" placeholder="68,500" defaultValue={hull?.displacement_lb ?? ""} /></label>
          <label>
            Load condition
            <select name="displacement_condition" defaultValue={hull?.displacement_condition ?? ""}>
              <option value="">Choose one</option>
              {LOAD_CONDITIONS.map((c) => <option key={c} value={c}>{LOAD_CONDITION_LABELS[c]}</option>)}
            </select>
          </label>
          <label className="full">Where the figure comes from<input name="displacement_source" maxLength={200} placeholder="Builder's spec sheet, 2016" defaultValue={hull?.displacement_source ?? ""} /></label>
        </div>
      </fieldset>
    </>
  );
}

function registerDrawer(sp: DrawerParams): DrawerContent {
  return {
    kicker: "The Marina",
    title: "Register a boat",
    body: (
      <>
        <Flash msg={sp.msg} />
        <p className="soft">Name, type, length and year are enough to start. The rest can follow when you have the papers to hand.</p>
        <form action={addHull} className="grid">
          <HullFields />
          <div><button type="submit">Register</button></div>
        </form>
      </>
    ),
  };
}

function BuilderList({ id, builders }: { id: string; builders: string[] }) {
  return (
    <datalist id={id}>
      {builders.map((b) => <option key={b} value={b} />)}
    </datalist>
  );
}

function OfferSection({
  hullId,
  builder,
  offer,
  inquiries,
  builders,
}: {
  hullId: string;
  builder: string | null;
  offer: HullOffer | null;
  inquiries: Inquiry[];
  builders: string[];
}) {
  return (
    <>
      {!builder && (
        <form action={setBuilder.bind(null, hullId)} className="row">
          <label>
            Builder
            <input name="builder" list="builder-list" maxLength={80} required placeholder="Jarrett Bay" />
          </label>
          <BuilderList id="builder-list" builders={builders} />
          <button className="ghost small" type="submit">Save</button>
          <span className="note">Suggestions match on builder first, so add it if you know it.</span>
        </form>
      )}
      {offer ? (
        <p className="soft">
          {offer.status === "for sale" ? "For sale" : "Open to offers"}
          {offer.asking_usd != null && <>, asking <span className="data">{formatUsd(offer.asking_usd)}</span></>} since {fmtDate(offer.created_at)}.
          Members whose boats are like her see her under You might like{offer.show_name ? "" : ", without her name"}.
        </p>
      ) : (
        <p className="soft">
          She is private. Offer her and members with similar boats see her builder, size, year, engines, home port and your note,
          never her log or her Coast Guard record. They can send you a message; you decide whether to answer.
        </p>
      )}
      <details className="fold" open={!offer}>
        <summary>{offer ? "Change how she is offered" : "Offer her to members"}</summary>
        <form action={setOffer.bind(null, hullId)} className="grid">
          <label>
            How
            <select name="status" defaultValue={offer?.status ?? "open to offers"}>
              {OFFER_STATUSES.map((st) => <option key={st}>{st}</option>)}
            </select>
          </label>
          <label>Asking, $<input name="asking_usd" inputMode="decimal" defaultValue={offer?.asking_usd ?? ""} placeholder="Leave blank to talk price" /></label>
          <label className="full">Note to members<textarea name="note" maxLength={1000} defaultValue={offer?.note ?? ""} /></label>
          <label className="check"><input type="checkbox" name="show_name" defaultChecked={offer?.show_name ?? true} /> Show her name</label>
          <div><button type="submit">{offer ? "Save" : "Offer her"}</button></div>
        </form>
        {offer && (
          <form action={withdrawOffer.bind(null, hullId)}>
            <button className="ghost small" type="submit">Withdraw her</button>
          </form>
        )}
      </details>
      {inquiries.length > 0 && (
        <>
          <h4>Members asking about her</h4>
          <ol className="log">
            {inquiries.map((q) => (
              <li key={q.id}>
                <p><span className="data">{fmtDate(q.created_at)}</span> {q.message}</p>
                <p className="note">Reach them at {q.contact}</p>
                <form action={dismissInquiry.bind(null, hullId, q.id)}>
                  <button className="ghost small" type="submit">Clear</button>
                </form>
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}

/** Plain links to YachtWorld's own search. Nothing is fetched or stored from it. */
function YachtWorldLinks({ hull }: { hull: { builder?: string | null; hull_type: string; length_ft: number; year: number } }) {
  return (
    <div className="outbound">
      <span className="note">Similar boats on YachtWorld</span>
      <ul className="chips">
        {yachtWorldSearches(hull).map((l) => (
          <li key={l.href}>
            <a href={l.href} target="_blank" rel="noopener noreferrer">{l.label} ↗</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- You might like ---------- */

function likesDrawer(sp: DrawerParams, o: Overview): DrawerContent {
  const items = o.suggestions;
  return {
    kicker: "From members' boats",
    title: "You might like",
    body: (
      <>
        <Flash msg={sp.msg ?? o.suggestionsError ?? undefined} />
        <p className="soft">
          Boats other members have offered that resemble one of yours, by builder, type, length, year and engines. Every one was put
          forward by her owner. Nothing here is copied from a listing site.
        </p>
        {items.length === 0 ? (
          <p className="empty">No member has offered a boat like yours yet. Until one does, the searches under each of your boats go straight to YachtWorld.</p>
        ) : (
          <ol className="likes">
            {items.map((x) => (
              <li key={x.hull_id} className={sp.ask === x.hull_id ? "is-active" : undefined}>
                <SuggestionCard s={x} />
                <details className="fold" open={sp.ask === x.hull_id}>
                  <summary>Ask the owner</summary>
                  <form action={askAboutBoat.bind(null, x.hull_id)} className="grid">
                    <label className="full">Message<textarea name="message" required minLength={3} maxLength={2000} /></label>
                    <label className="full">How they can reach you<input name="contact" required maxLength={200} defaultValue={o.user?.email ?? ""} /></label>
                    <div><button type="submit">Send</button></div>
                    <p className="note full">The owner sees your message and this contact, nothing else from your account.</p>
                  </form>
                </details>
              </li>
            ))}
          </ol>
        )}
        <h3>Search YachtWorld for boats like yours</h3>
        {o.hulls.length === 0 ? (
          <p className="empty">Register a boat and searches for boats like her appear here.</p>
        ) : (
          o.hulls.map((h) => (
            <div key={h.id}>
              <h4>{h.name}</h4>
              <YachtWorldLinks hull={h} />
            </div>
          ))
        )}
      </>
    ),
  };
}

export function SuggestionCard({ s }: { s: Suggestion }) {
  const engine = s.engine_make ? `${s.engine_count > 1 ? `${s.engine_count} × ` : ""}${s.engine_make} ${s.engine_model ?? ""}`.trim() : null;
  return (
    <div className="like">
      <div className="kicker">{s.status === "for sale" ? "For sale" : "Open to offers"}{s.home_port ? ` · ${s.home_port}` : ""}</div>
      <div className="like-title">
        {s.name ?? "Name withheld"}
        <span className="data">{s.asking_usd != null ? formatUsd(s.asking_usd) : "Price on asking"}</span>
      </div>
      <p className="hull-spec">{[s.builder, `${s.length_ft} ft ${s.hull_type}, ${s.year}`, engine].filter(Boolean).join(" · ")}</p>
      <p className="note">{suggestionReasons(s)}.</p>
      {s.note && <p className="soft">{s.note}</p>}
    </div>
  );
}

/* ---------- Market ---------- */

async function marketDrawer(sp: DrawerParams): Promise<DrawerContent> {
  const { segments, error } = await market();
  const sales = segments.reduce((n, s) => n + s.sales_count, 0);
  return {
    kicker: `${sales} sales over 24 months`,
    title: "Market",
    body: (
      <>
        <p className="soft">
          Sold prices grouped by type and length. The bar is the middle half of sales, rounded to the nearest thousand dollars,
          and the mark across it is the median. A segment shows no range until five sales stand behind it. Figures come from
          brokers who share them with us and from owners who report their own.
        </p>
        <Flash msg={error ?? undefined} />
        {segments.length === 0 ? (
          <p className="empty">No sales recorded yet.</p>
        ) : (
          <>
            <RangeAxis />
            <ul className="segments">
              {segments.map((s) => {
                const key = `${s.hull_type}|${s.band}`;
                return (
                  <li key={key} className={sp.seg === key ? "is-active" : undefined}>
                    <div className="seg-name">{s.hull_type}<span className="note">{s.band}</span></div>
                    <RangeBar s={s} />
                    <dl className="seg-figures">
                      <div><dt>Range</dt><dd className="data">{s.p25 != null ? `${formatUsd(s.p25)} to ${formatUsd(s.p75)}` : "–"}</dd></div>
                      <div><dt>Median</dt><dd className="data">{formatUsd(s.median)}</dd></div>
                      <div><dt>Sales</dt><dd className="data">{s.sales_count}</dd></div>
                      <div><dt>Confidence</dt><dd>{CONFIDENCE[s.confidence]}</dd></div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p className="note">Estimates from reported sales, for reference when you price a boat.</p>
      </>
    ),
  };
}

/* ---------- Search the log ---------- */

export function SearchForm({ q, category, id }: { q?: string; category?: string; id?: string }) {
  return (
    <form action="/" className="search">
      <input type="hidden" name="panel" value="search" />
      <input id={id} name="q" defaultValue={q} placeholder="CAT C32, Seakeeper 16, radar" aria-label="What was worked on" />
      <select name="category" defaultValue={category ?? ""} aria-label="Category">
        <option value="">Any category</option>
        {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
      </select>
      <button type="submit">Search</button>
    </form>
  );
}

async function searchDrawer(sp: DrawerParams, here: string): Promise<DrawerContent> {
  const cat = (JOB_CATEGORIES as readonly string[]).includes(sp.category ?? "") ? sp.category! : null;
  const found = await searchLog(sp.q?.trim() || null, cat);
  if (!found) return needsAccount(here, "The log is searched by members, across every boat in the Marina.");
  return {
    kicker: "Signed work, every member's boats",
    title: sp.q ? `“${sp.q}”` : "Search the log",
    body: (
      <>
        <SearchForm q={sp.q} category={cat ?? undefined} />
        <p className="note">No single boat or owner is shown, and a result appears once three signed jobs stand behind it.</p>
        <Flash msg={found.error ?? undefined} />
        {found.results.length === 0 ? (
          <p className="empty">Not enough signed jobs for that yet. The answer fills in as shops sign more work.</p>
        ) : (
          <ul className="results">
            {found.results.map((r) => (
              <li key={`${r.equipment}-${r.category}`}>
                <div className="results-head">
                  <strong>{r.equipment}</strong>
                  <span className="kicker">{r.category} · {r.jobs} signed jobs</span>
                </div>
                <dl className="readings">
                  <div><dt>Middle half</dt><dd className="data">{formatUsd(r.cost_p25)} to {formatUsd(r.cost_p75)}</dd></div>
                  <div><dt>Median</dt><dd className="data">{formatUsd(r.cost_median)}</dd></div>
                  <div><dt>Days out</dt><dd className="data">{r.days_min != null ? `${r.days_min} to ${r.days_max}` : "–"}</dd></div>
                </dl>
                <p className="note">Done by {r.shop_kinds.join(", ")}{r.towns?.length ? `, in ${r.towns.join(", ")}` : ""}</p>
              </li>
            ))}
          </ul>
        )}
      </>
    ),
  };
}

/* ---------- Soundings ---------- */

function soundingsDrawer(sp: DrawerParams): DrawerContent {
  return {
    kicker: "Soundings",
    title: "Tell us what you paid",
    body: sp.sent ? (
      <p className="flash" role="status">Thank you. It goes to the Soundings editor, who will check it before it joins the record.</p>
    ) : (
      <>
        <p className="soft">
          Soundings runs reader-sent costs in each issue. Send an install, a refit or a purchase and the editors will check it
          and add it to the record without your name. You don&apos;t need an account.
        </p>
        <Flash msg={sp.msg} />
        <form action={sendCost} className="grid">
          <label className="full">What it was<input name="what" required minLength={3} maxLength={300} placeholder="Seakeeper 16 install" /></label>
          <label>
            Category
            <select name="category" defaultValue="other">
              {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label>The boat<input name="boat" placeholder="2016 61 ft convertible" maxLength={120} /></label>
          <label>Cost, $<input name="cost_usd" inputMode="decimal" /></label>
          <label>Shop and town<input name="shop_and_town" maxLength={160} /></label>
          <label className="full">Email, if we may ask a question<input name="contact_email" type="email" autoComplete="email" /></label>
          <div><button type="submit">Send it</button></div>
        </form>
      </>
    ),
  };
}

/* ---------- For shops ---------- */

async function shopDrawer(sp: DrawerParams, here: string): Promise<DrawerContent> {
  const q = await shopQueue();
  if (!q) return needsAccount(here, "Shops sign the work they did from their own account.");
  return {
    kicker: "For shops",
    title: "Waiting for your signature",
    body: (
      <>
        <p className="soft">
          When an owner or captain logs work your shop did, it waits here for you to confirm. A signed entry is what makes the
          record worth something to the next buyer.
        </p>
        <Flash msg={sp.msg} />
        {!q.linked ? (
          <p className="empty">Your account is not linked to a shop yet. Write to the editors with the shop&apos;s name and town and we will link it.</p>
        ) : q.items.length === 0 ? (
          <p className="empty">Nothing waiting for a signature.</p>
        ) : (
          <ul className="queue">
            {q.items.map((e) => (
              <li key={e.id}>
                <div className="kicker">{e.shop} · {fmtDate(e.performed_on)}{e.engine_hours != null ? ` · ${fmtHours(e.engine_hours)} h` : ""}</div>
                <p>{e.job}</p>
                {e.parts && <p className="note">Parts: {e.parts}</p>}
                <p className="data">{formatUsd(e.cost_usd)}</p>
                <form action={signEntry} className="row">
                  <input type="hidden" name="entry_id" value={e.id} />
                  <input name="note" placeholder="Optional note, such as a work-order number" aria-label="Note" />
                  <button type="submit" name="decision" value="sign">Sign</button>
                  <button className="ghost" type="submit" name="decision" value="decline">Decline</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </>
    ),
  };
}

/* ---------- Editor's desk ---------- */

const editorsOnly: DrawerContent = { kicker: "Editors", title: "Editors only", body: <p className="empty">This desk opens for the editors&apos; accounts.</p> };

async function editorDrawer(sp: DrawerParams): Promise<DrawerContent> {
  const d = await editorDesk();
  if (!d) return editorsOnly;
  const verification = (
    <select name="verification" defaultValue="broker_reported">
      {VERIFICATIONS.map((v) => <option key={v} value={v}>{v.replace("_", " ")}</option>)}
    </select>
  );
  return {
    kicker: "Editors",
    title: "Editor's desk",
    body: (
      <>
        <Flash msg={sp.msg} />
        <p>
          <Link href={helmHref({ panel: "uscg" })} scroll={false}>Coast Guard records</Link>: look up documented vessels, watch them weekly, link them to Marina hulls.
        </p>

        <details className="fold" open>
          <summary>Reader costs waiting <span className="count">{d.submissions.length}</span></summary>
          {d.submissions.length === 0 ? (
            <p className="empty">Nothing new from readers.</p>
          ) : (
            <ul className="queue">
              {d.submissions.map((s) => (
                <li key={s.id}>
                  <div className="kicker">{s.category} · {fmtDate(s.created_at)}</div>
                  <p><b>{s.what}</b>{s.boat ? `, ${s.boat}` : ""}</p>
                  <p className="soft">
                    <span className="data">{formatUsd(s.cost_usd)}</span>
                    {s.shop_and_town ? ` · ${s.shop_and_town}` : ""}
                    {s.contact_email ? ` · ${s.contact_email}` : ""}
                  </p>
                  <form action={reviewSubmission} className="row">
                    <input type="hidden" name="id" value={s.id} />
                    <input name="note" placeholder="Note for the file" aria-label="Note for the file" />
                    <button type="submit" name="decision" value="accept">Accept</button>
                    <button className="ghost" type="submit" name="decision" value="reject">Reject</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </details>

        <details className="fold">
          <summary>Import a broker&apos;s spreadsheet</summary>
          <p className="soft">
            Save the sheet as CSV. It needs the sale date, price, length and year; type, builder and engine hours are read when
            present. Headings such as &quot;Close Date&quot;, &quot;Sold Price&quot; and &quot;LOA&quot; are recognised.
            Nothing is imported if a row can&apos;t be read, unless you tick the box.
          </p>
          <form action={importBrokerFile} className="grid">
            <label>CSV file<input name="file" type="file" accept=".csv,text/csv" required /></label>
            <label>Sent by<input name="source_name" required placeholder="Broker or person" /></label>
            <label>Verification{verification}</label>
            <label className="row full check">
              <input type="checkbox" name="import_anyway" /> Import the rows that read cleanly and skip the rest
            </label>
            <div><button type="submit">Import</button></div>
          </form>
          {!!d.batches.length && <p className="note">Recent imports: {d.batches.map((b) => `${b.source_name} (${b.row_count})`).join(", ")}</p>}
        </details>

        <details className="fold">
          <summary>Record one sale</summary>
          <form action={addSale} className="grid">
            <label>Sold on<input name="sold_on" type="date" required /></label>
            <label>Price, $<input name="price_usd" inputMode="decimal" required /></label>
            <label>Type<select name="hull_type" defaultValue="convertible">{HULL_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Length, ft<input name="length_ft" type="number" step="0.1" required /></label>
            <label>Year<input name="year" type="number" required /></label>
            <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
            <label>Builder<input name="builder_name" /></label>
            <label>Source<input name="source_name" required /></label>
            <label>Verification{verification}</label>
            <div><button type="submit">Record</button></div>
          </form>
        </details>

        <details className="fold">
          <summary>Latest sales <span className="count">{d.sales.length}</span></summary>
          <div className="scroll">
            <table>
              <thead><tr><th>Sold</th><th>Boat</th><th>Hours</th><th>Price</th><th>Source</th></tr></thead>
              <tbody>
                {d.sales.map((s) => (
                  <tr key={s.id}>
                    <td className="data">{fmtDate(s.sold_on)}</td>
                    <td>{s.length_ft} ft {s.hull_type}, {s.year}</td>
                    <td className="n">{fmtHours(s.engine_hours)}</td>
                    <td className="n">{formatUsd(s.price_usd)}</td>
                    <td>{s.source_name}<div className="note">{s.verification.replace("_", " ")}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>

        <details className="fold">
          <summary>Listings tracked by hand <span className="count">{d.listings.length}</span></summary>
          <form action={addListing} className="grid">
            <label className="full">Description<input name="description" required placeholder="61 ft convertible, 2016, twin CAT C32" /></label>
            <label>Type<select name="hull_type" defaultValue="convertible">{HULL_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
            <label>Length, ft<input name="length_ft" type="number" step="0.1" required /></label>
            <label>Year<input name="year" type="number" required /></label>
            <label>Engine hours<input name="engine_hours" inputMode="numeric" /></label>
            <label>Listed by<input name="source" required /></label>
            <label>Link<input name="url" type="url" /></label>
            <label>First listed<input name="first_listed_on" type="date" required /></label>
            <label>Asking, $<input name="asking_usd" inputMode="decimal" required /></label>
            <div><button type="submit">Add listing</button></div>
          </form>
          <ul className="queue">
            {d.listings.map((l) => (
              <li key={l.id}>
                <div className="kicker">{l.status} · {l.source} · listed {fmtDate(l.first_listed_on)}</div>
                <p>{l.description}</p>
                <p className="data">
                  {formatUsd(l.asking_usd)}
                  {(l.price_events ?? []).map((p) => ` → ${formatUsd(p.asking_usd)} (${fmtDate(p.on_date)})`).join("")}
                </p>
                <form action={addPriceChange} className="row">
                  <input type="hidden" name="listing_id" value={l.id} />
                  <input name="on_date" type="date" required aria-label="Date" />
                  <input name="asking_usd" placeholder="New asking" required aria-label="New asking price" />
                  <select name="status" defaultValue="" aria-label="Status">
                    <option value="">Status unchanged</option>
                    <option>listed</option><option>under contract</option><option>sold</option><option>withdrawn</option>
                  </select>
                  <button className="ghost" type="submit">Record change</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      </>
    ),
  };
}

const SUMMARY_FIELDS: UscgField[] = ["official_number", "hin", "builder", "year_built", "length_ft", "hailing_port", "service_type", "status", "managing_owner"];

async function uscgDrawer(sp: DrawerParams): Promise<DrawerContent> {
  const found = await uscgDesk({ hin: sp.hin, on: sp.on, name: sp.name, year: sp.year });
  if (!found) return editorsOnly;
  const { desk, results, lookupError } = found;
  return {
    kicker: "Editor's desk",
    title: "Coast Guard records",
    body: (
      <>
        <Flash msg={sp.msg} />
        <p className="soft">
          Public Coast Guard documentation data for documented vessels. Every value shows where it came from and when it was
          last confirmed, and a change between imports is kept as history. Managing owners stay on this desk and are never
          shown to members or the public.
        </p>
        <form action="/" className="grid">
          <input type="hidden" name="panel" value="uscg" />
          <label>HIN<input name="hin" defaultValue={sp.hin} /></label>
          <label>Official number<input name="on" defaultValue={sp.on} inputMode="numeric" /></label>
          <label>Name<input name="name" defaultValue={sp.name} /></label>
          <label>Year built<input name="year" defaultValue={sp.year} type="number" /></label>
          <div><button type="submit">Look up in PSIX</button></div>
        </form>
        {lookupError && <p className="flash">PSIX did not answer: {lookupError}</p>}
        {results &&
          (results.length === 0 ? (
            !lookupError && <p className="empty">PSIX has no vessel matching that. Only documented vessels are there; state-registered boats are not.</p>
          ) : (
            <div className="scroll">
              <table>
                <thead><tr><th>Name</th><th>Number</th><th>HIN</th><th>Built</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {results.map((r) => (
                    <tr key={r.vesselId}>
                      <td>{r.name}</td>
                      <td className="data">{r.identification ?? "–"}</td>
                      <td className="data">{r.hin ?? "–"}</td>
                      <td className="n">{r.yearBuilt ?? "–"}</td>
                      <td>{r.status ?? "–"}</td>
                      <td>
                        <form action={trackPsixVessel}>
                          <input type="hidden" name="vessel_id" value={r.vesselId} />
                          <button className="ghost small" type="submit">Import and watch</button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

        <h3>Known vessels <span className="count">{desk.vessels.length}</span></h3>
        {!desk.vessels.length && <p className="empty">No vessels yet. Look one up above, or import an MVUS file.</p>}
        <ul className="log">
          {desk.vessels.map((v) => (
            <li key={v.id}>
              <details>
                <summary>
                  <span className="log-job"><strong>{v.name}</strong></span>
                  <span className={`light ${v.watch ? "light-signed" : "light-owner_logged"}`}><i aria-hidden />{v.watch ? "Watched" : "Not watched"}</span>
                  <span className="log-cost note">fetched {fmtDate(v.last_fetched_at)}</span>
                </summary>
                <dl className="record">
                  {SUMMARY_FIELDS.flatMap((f) =>
                    v.values.filter((c) => c.field === f).map((c) => (
                      <div key={`${f}-${c.value}`}>
                        <dt>{FIELD_LABELS[f]}{c.sensitive ? " (editors only)" : ""}</dt>
                        <dd className="data">{c.value}</dd>
                        <dd className="note">{c.source_ref}, seen {fmtDate(c.first_seen_at)} to {fmtDate(c.last_seen_at)}</dd>
                      </div>
                    )),
                  )}
                </dl>
                {!!v.changes.length && (
                  <ul className="note">
                    {v.changes.map((c, i) => (
                      <li key={i}>{fmtDate(c.changed_by)}: {FIELD_LABELS[c.field]} {c.old_value} → {c.new_value} ({c.source_ref})</li>
                    ))}
                  </ul>
                )}
                <div className="row">
                  <form action={linkHull} className="row">
                    <input type="hidden" name="id" value={v.id} />
                    <select name="hull_id" defaultValue={v.hull_id ?? ""} aria-label="Hull in the Marina">
                      <option value="">Not linked to a Marina hull</option>
                      {desk.hulls.map((h) => <option key={h.id} value={h.id}>{h.name}, {h.year}, {h.length_ft} ft</option>)}
                    </select>
                    <button className="ghost small" type="submit">Save link</button>
                  </form>
                  <form action={setWatch}>
                    <input type="hidden" name="id" value={v.id} />
                    <input type="hidden" name="watch" value={v.watch ? "off" : "on"} />
                    <button className="ghost small" type="submit">{v.watch ? "Stop watching" : "Watch weekly"}</button>
                  </form>
                </div>
                {v.match && <p className="note">Matched by {v.match.replace("_", " ")}{v.hullName ? ` to ${v.hullName}` : ""}</p>}
              </details>
            </li>
          ))}
        </ul>

        {!!desk.runs.length && (
          <details className="fold">
            <summary>Recent imports <span className="count">{desk.runs.length}</span></summary>
            <div className="scroll">
              <table>
                <thead><tr><th>Started</th><th>Source</th><th>What</th><th>Vessels</th><th>Changed</th><th>Result</th></tr></thead>
                <tbody>
                  {desk.runs.map((r) => (
                    <tr key={r.id}>
                      <td className="data">{fmtDate(r.started_at)}</td>
                      <td>{r.source.toUpperCase()}<div className="note">{r.triggered_by}</div></td>
                      <td>{r.description}</td>
                      <td className="n">{r.vessels_seen}</td>
                      <td className="n">{r.values_changed}</td>
                      <td>{r.error ?? (r.finished_at ? "done" : "running")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
        <p className="note">Bulk MVUS imports and the weekly refresh run from the command line and GitHub Actions; the README has the steps.</p>
      </>
    ),
  };
}

/* ---------- Sign in ---------- */

function signinDrawer(sp: DrawerParams, o: Overview): DrawerContent {
  if (o.user) return { kicker: "Members", title: "Signed in", body: <p className="soft">You are signed in as {o.user.email}.</p> };
  return {
    kicker: "Members",
    title: "Sign in",
    body: sp.sent ? (
      <p className="flash" role="status">Check your email for a sign-in link. It works once and expires within the hour.</p>
    ) : (
      <>
        <p className="soft">We send a one-time link to your email. There is no password to keep.</p>
        <Flash msg={sp.error} />
        <SignInForm next={sp.next ?? "/"} />
      </>
    ),
  };
}
