import Link from "next/link";
import { Drawer } from "@/components/helm/Drawer";
import { drawerFor, SearchForm, type DrawerParams } from "@/components/helm/drawers";
import { fmtDate, fmtHours, hullSpec } from "@/components/helm/format";
import { CONFIDENCE, Dial, TrendMark, type Trend, RangeAxis, RangeBar, SignedDial, StatusLight } from "@/components/helm/gauges";
import { HelmKeys } from "@/components/helm/HelmKeys";
import { Instrument } from "@/components/helm/Instrument";
import { hullArt, LineArt, type ArtName } from "@/components/helm/LineArt";
import { SignInForm } from "@/components/helm/SignIn";
import { overview, type Overview } from "@/lib/helm/data";
import { suggestionReasons } from "@/lib/listings/suggest";
import { helmHref, isPanel, WIDE_PANELS } from "@/lib/helm/href";
import { formatUsd } from "@/lib/valuation";

export const dynamic = "force-dynamic";

const TODAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "America/New_York" });

export default async function Helm({ searchParams }: { searchParams: Promise<DrawerParams> }) {
  const sp = await searchParams;
  const panel = isPanel(sp.panel) ? sp.panel : null;
  const o = await overview();
  const drawer = panel ? await drawerFor(panel, sp, o) : null;
  const wide = !!panel && WIDE_PANELS.includes(panel);

  return (
    <div className={`helm${panel ? " has-drawer" : ""}${wide ? " drawer-is-wide" : ""}`}>
      <div className="console">
        <header className="masthead">
          <Link href="/" className="lockup" aria-label="Deadrise, A Maritime Journal" scroll={false}>
            <span className="lockup-issue">Triannual · No. 01 · MMXXVI</span>
            <span className="wordmark">DEADRISE</span>
            <span className="descriptor">A Maritime Journal</span>
          </Link>
          <div className="mast-status">
            <div className="kicker">{TODAY.format(new Date())}</div>
            {o.user ? (
              <form action="/auth/signout" method="post" className="row">
                <span className="soft-light">{o.user.email}{o.isEditor ? " · editor" : ""}</span>
                <button className="ghost small" type="submit">Sign out</button>
              </form>
            ) : (
              <Link className="btn-ghost" href={helmHref({ panel: "signin" })} scroll={false}>Sign in</Link>
            )}
          </div>
        </header>

        {o.sample && <p className="sample-flag">Sample data. Every boat, shop and figure on this screen is invented, and nothing you enter is saved.</p>}
        {!panel && sp.msg && <p className="flash flash-dark" role="status">{sp.msg}</p>}

        <Bearings o={o} />

        <div className="deck">
          <MarinaPanel o={o} activeHull={panel === "hull" ? sp.id : undefined} />
          <MarketPanel o={o} activeSeg={panel === "market" ? sp.seg : undefined} />
          {o.register && o.register.total > 0 && <RegisterPanel o={o} />}
          <SearchPanel o={o} />
          <SoundingsPanel />
          {o.user && <LikesPanel o={o} active={panel === "likes"} />}
          {o.isShop && <ShopPanel o={o} />}
          {o.editor && <EditorPanel o={o} />}
        </div>

        <p className="helm-hint">
          Turn a boat over with its round button to see her latest work. Click a row to glance at it. Double-click, or Open, to bring it up beside the helm. <kbd>Esc</kbd> puts it away,{" "}
          <kbd>/</kbd> goes to the log search.
        </p>
      </div>

      {panel && drawer && (
        <Drawer kicker={drawer.kicker} title={drawer.title} closeHref="/" wide={wide}>
          {drawer.body}
        </Drawer>
      )}
      <HelmKeys />
    </div>
  );
}

/* ---------- Bearings: the row of readouts across the top ---------- */

function Readout({
  label,
  value,
  href,
  tone,
  fraction,
  size,
  trend,
}: {
  label: string;
  value: React.ReactNode;
  href?: string;
  tone?: "alert";
  fraction?: number;
  size?: "sm" | "md";
  trend?: Trend;
}) {
  const dial = <Dial value={value} label={label} fraction={fraction} tone={tone} size={size} trend={trend} />;
  return href ? (
    <Link className="readout" href={href} scroll={false}>{dial}</Link>
  ) : (
    <div className="readout">{dial}</div>
  );
}

function Bearings({ o }: { o: Overview }) {
  const ranged = o.segments.filter((s) => s.median != null);
  const sales = o.segments.reduce((n, s) => n + s.sales_count, 0);
  const jobs = o.hulls.reduce((n, h) => n + h.jobs, 0);
  const signed = o.hulls.reduce((n, h) => n + h.signed, 0);
  const waiting = o.hulls.reduce((n, h) => n + h.waiting, 0);
  const jobs30 = o.hulls.reduce((n, h) => n + h.jobsLast30, 0);
  const firstWaiting = o.hulls.find((h) => h.waiting > 0);
  return (
    <section className="bearings" aria-label="Bearings">
      <div className="cluster">
      {/* One line runs through the cluster and ties the readouts together. */}
      <svg className="cluster-line" viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden focusable="false">
        <path d="M0 50 C150 64 250 36 400 50 S650 64 800 50 S1050 36 1200 50" />
      </svg>
      {o.user ? (
        <>
          <Readout label={o.hulls.length === 1 ? "Boat in the Marina" : "Boats in the Marina"} value={o.hulls.length} />
          <Readout label="Jobs logged" value={jobs} trend={jobs30 ? { dir: "up", text: `${jobs30} in 30 days` } : undefined} />
          <Readout label="Signed by the shop" value={jobs ? `${Math.round((signed / jobs) * 100)}%` : "–"} fraction={jobs ? signed / jobs : 0} />
          <Readout
            label="Waiting for a shop"
            value={waiting}
            href={firstWaiting ? helmHref({ panel: "hull", id: firstWaiting.id }) : undefined}
            tone={waiting ? "alert" : undefined}
          />
        </>
      ) : (
        <>
          <Readout label="Segments with a range" value={`${ranged.length}/${o.segments.length}`} fraction={o.segments.length ? ranged.length / o.segments.length : 0} href={helmHref({ panel: "market" })} />
        </>
      )}
      <Readout label="Sales behind the ranges" value={sales} href={helmHref({ panel: "market" })} />
      {o.isShop && <Readout label="Waiting for your signature" value={o.shopWaiting} href={helmHref({ panel: "shop" })} tone={o.shopWaiting ? "alert" : undefined} />}
      {o.editor && <Readout label="Reader costs to review" value={o.editor.submissions} href={helmHref({ panel: "editor" })} tone={o.editor.submissions ? "alert" : undefined} />}
      </div>
    </section>
  );
}

/* ---------- Panels ---------- */

function PanelHead({ id, kicker, title, action, art }: { id: string; kicker: string; title: string; action?: React.ReactNode; art?: ArtName }) {
  return (
    <header className="panel-head">
      <div>
        <div className="eyebrow">{kicker}</div>
        <h2 id={id}>{title}</h2>
      </div>
      {art && <LineArt name={art} className={`panel-art art-${art}`} />}
      {action}
    </header>
  );
}

function MarinaPanel({ o, activeHull }: { o: Overview; activeHull?: string }) {
  return (
    <section className="panel panel-marina" aria-labelledby="p-marina">
      <PanelHead
        id="p-marina"
        kicker={o.user ? "Your boats" : "Owners and captains"}
        title="The Marina"
        art={o.user && o.hulls.length ? undefined : "convertible"}
        action={o.user ? <Link className="btn-ghost" href={helmHref({ panel: "register" })} scroll={false}>Register a boat</Link> : undefined}
      />
      {!o.user ? (
        <div className="panel-intro">
          <p>
            Keep each boat&apos;s service log in one place. The shops that do the work sign each entry, so the record holds up when
            the boat changes hands.
          </p>
          <SignInForm next="/" compact />
          <ol className="course">
            <li><strong>Log the work</strong>Owner or captain enters the job, the hours and what it cost.</li>
            <li><strong>The shop signs</strong>The yard or engine shop that did it confirms the entry from its own account.</li>
            <li><strong>The record travels</strong>A signed log goes with the boat when she is sold, costs shown only where you choose.</li>
          </ol>
        </div>
      ) : o.hulls.length === 0 ? (
        <div className="panel-intro">
          <p>No boats yet. Register the first one and its service log starts from there.</p>
          <Link className="btn" href={helmHref({ panel: "register" })} scroll={false}>Register a boat</Link>
        </div>
      ) : (
        <div className="hulls">
          {o.hulls.map((h) => (
            <Instrument
              key={h.id}
              href={helmHref({ panel: "hull", id: h.id })}
              kicker={h.role === "owner" ? "Owner" : "Captain"}
              title={h.name}
              active={activeHull === h.id}
              plate={<LineArt name={hullArt(h.hull_type)} />}
              peek={<HullBack h={h} />}
            >
              <p className="hull-spec">{hullSpec(h)}</p>
              {h.brief && <p className="hull-line">{firstSentence(h.brief)}</p>}
              <div className="hull-gauges">
                <SignedDial signed={h.signed} jobs={h.jobs} />
                <dl className="readings">
                  <div>
                    <dt>Hours</dt>
                    <dd>
                      <span className="data">{fmtHours(h.hours)}</span>
                      {h.hoursRun && h.hoursRun.hours > 0 && (
                        <TrendMark trend={{ dir: "up", text: `${fmtHours(h.hoursRun.hours)} since ${fmtDate(h.hoursRun.since).replace(/ \d{4}$/, "")}` }} />
                      )}
                    </dd>
                  </div>
                  <div><dt>Last work</dt><dd>{fmtDate(h.lastOn)}</dd></div>
                  <div><dt>Logged spend</dt><dd className="data">{formatUsd(h.spend)}</dd></div>
                </dl>
              </div>
              {h.waiting > 0 && (
                <p className="hull-alert">
                  <StatusLight status="awaiting_signature" /> {h.waiting} {h.waiting === 1 ? "entry" : "entries"}
                </p>
              )}
            </Instrument>
          ))}
        </div>
      )}
    </section>
  );
}

/** The first sentence of the owner's brief: the one line of feeling on a card's face. */
function firstSentence(s: string) {
  const m = s.match(/^.*?[.!?](?=\s|$)/);
  return m ? m[0] : s;
}

/**
 * The back of a boat's card: the owner's brief, the thread that ties her to
 * her builder, her water and her power, then the builder's answer and what
 * changed from the yard's last hull. Without a brief, her latest work.
 */
function HullBack({ h }: { h: Overview["hulls"][number] }) {
  const engines = [h.engine_count > 1 ? `${h.engine_count} ×` : null, h.engine_make, h.engine_model].filter(Boolean).join(" ");
  const knots = [
    { k: "Builder", v: [h.builder, h.builder_hull_no ? `hull ${h.builder_hull_no}` : null].filter(Boolean).join(", ") },
    { k: "Home water", v: h.home_port },
    { k: "Power", v: h.engine_make || h.engine_model ? engines : null },
  ].filter((x): x is { k: string; v: string } => !!x.v);
  return (
    <div className="hull-back">
      {h.brief && (
        <>
          <span className="eyebrow">The brief</span>
          <p className="brief-text">{h.brief}</p>
        </>
      )}
      {knots.length > 1 && (
        <ol className="thread" aria-label="What ties her together">
          {knots.map((x) => (
            <li key={x.k}>
              <span className="thread-k">{x.k}</span>
              <span className="thread-v">{x.v}</span>
            </li>
          ))}
        </ol>
      )}
      {h.answer && (
        <>
          <span className="eyebrow">The builder&apos;s answer</span>
          <p>{h.answer}</p>
        </>
      )}
      {h.from_last_build && (
        <>
          <span className="eyebrow">From the last build</span>
          <p>{h.from_last_build}</p>
        </>
      )}
      {!h.brief && (
        <>
          <span className="eyebrow">Latest work</span>
          {h.recent.length ? (
            <ol className="peek-log">
              {h.recent.map((e) => (
                <li key={e.id}>
                  <span className="data">{fmtDate(e.performed_on)}</span>
                  <span className="peek-job">{e.job}</span>
                  <StatusLight status={e.status} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="note">Nothing logged yet.</p>
          )}
          <p className="note">Add her brief, and the builder&apos;s answer to it, from Edit particulars in her record.</p>
        </>
      )}
    </div>
  );
}

function LikesPanel({ o, active }: { o: Overview; active: boolean }) {
  const top = o.suggestions.slice(0, 3);
  return (
    <section className="panel panel-likes" aria-labelledby="p-likes">
      <PanelHead
        id="p-likes"
        kicker="From members' boats"
        title="You might like"
        action={<Link className="btn-ghost" href={helmHref({ panel: "likes" })} scroll={false}>Open</Link>}
      />
      {top.length === 0 ? (
        <p className="soft-light">
          {o.hulls.length
            ? "No member has offered a boat like yours yet. Open this for YachtWorld searches matched to each of your boats."
            : "Register a boat and boats like her, offered by other members, show here."}
        </p>
      ) : (
        <div className="segrows">
          {top.map((x) => (
            <Instrument
              key={x.hull_id}
              variant="row"
              href={helmHref({ panel: "likes", ask: x.hull_id })}
              kicker={x.status === "for sale" ? "For sale" : "Open to offers"}
              title={x.name ?? `${x.length_ft} ft ${x.hull_type}`}
              active={active}
              peek={<p>{suggestionReasons(x)}.{x.note ? ` ${x.note}` : ""}</p>}
            >
              <span className="hull-spec">{[x.builder, `${x.length_ft} ft, ${x.year}`].filter(Boolean).join(" · ")}</span>
              <span className="seg-median data">{x.asking_usd != null ? formatUsd(x.asking_usd) : "Ask"}</span>
            </Instrument>
          ))}
        </div>
      )}
      {o.suggestions.length > 3 && <p className="panel-foot">{o.suggestions.length - 3} more in the drawer.</p>}
    </section>
  );
}

function MarketPanel({ o, activeSeg }: { o: Overview; activeSeg?: string }) {
  return (
    <section className="panel panel-market" aria-labelledby="p-market">
      <PanelHead
        id="p-market"
        kicker="Sold, last 24 months"
        title="Market"
        art="section"
        action={<Link className="btn-ghost" href={helmHref({ panel: "market" })} scroll={false}>Open</Link>}
      />
      {o.segmentsError && <p className="flash flash-dark">{o.segmentsError}</p>}
      {o.segments.length === 0 ? (
        <p className="soft-light">No sales recorded yet. Ranges appear here as brokers and owners report them.</p>
      ) : (
        <>
          <RangeAxis />
          <div className="segrows">
            {o.segments.map((s) => {
              const key = `${s.hull_type}|${s.band}`;
              return (
                <Instrument
                  key={key}
                  variant="row"
                  href={helmHref({ panel: "market", seg: key })}
                  title={s.hull_type}
                  kicker={s.band}
                  active={activeSeg === key}
                  peek={
                    s.median != null ? (
                      <p>
                        Middle half <span className="data">{formatUsd(s.p25)}</span> to <span className="data">{formatUsd(s.p75)}</span>, median{" "}
                        <span className="data">{formatUsd(s.median)}</span>. {s.sales_count} sales, {CONFIDENCE[s.confidence].toLowerCase()} confidence.
                      </p>
                    ) : (
                      <p>{s.sales_count} of the five sales needed before a range is shown.</p>
                    )
                  }
                >
                  <RangeBar s={s} />
                  <span className="seg-median data">{s.median != null ? formatUsd(s.median) : `${s.sales_count}/5`}</span>
                </Instrument>
              );
            })}
          </div>
        </>
      )}
      <p className="panel-foot">Bar: middle half of sales. Mark: median. Brighter bars stand on more sales.</p>
    </section>
  );
}

function RegisterPanel({ o }: { o: Overview }) {
  const r = o.register!;
  return (
    <section className="panel panel-register" aria-labelledby="p-register">
      <PanelHead
        id="p-register"
        kicker="Coast Guard register"
        title="Carolina hulls"
        action={<Link className="btn-ghost" href={helmHref({ panel: "hulls" })} scroll={false}>Open</Link>}
      />
      <div className="register-glance">
        <Readout size="sm" label="Documented hulls" value={r.total} href={helmHref({ panel: "hulls" })} />
        <Readout size="sm" label="For sale on YachtWorld" value={r.listed} href={helmHref({ panel: "hulls", listed: "1" })} />
        <div>
          <form action="/" className="row">
            <input type="hidden" name="panel" value="hulls" />
            <input name="q" placeholder="Name, official number or HIN" aria-label="Find a hull" />
            <button className="ghost small" type="submit">Find</button>
          </form>
          <ul className="chips">
            {r.builders.slice(0, 8).map((b) => (
              <li key={b.builder}>
                <Link href={helmHref({ panel: "hulls", builder: b.builder })} scroll={false}>{b.builder} · {b.vessels}</Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SearchPanel({ o }: { o: Overview }) {
  const tries = ["CAT C32", "Seakeeper 16", "Radar", "Bottom paint"];
  return (
    <section className="panel panel-search" aria-labelledby="p-search">
      <PanelHead id="p-search" kicker="Signed work, every boat" title="Search the log" art="cleat" />
      <SearchForm id="log-search" />
      <p className="soft-light">
        What a job costs and how long a boat is out, from entries the shops have signed.
        {o.user ? "" : " Members only."}
      </p>
      <div className="chips">
        {tries.map((t) => (
          <Link key={t} href={helmHref({ panel: "search", q: t })} scroll={false}>{t}</Link>
        ))}
      </div>
    </section>
  );
}

function SoundingsPanel() {
  return (
    <section className="panel panel-soundings" aria-labelledby="p-soundings">
      <PanelHead id="p-soundings" kicker="Soundings" title="Tell us what you paid" art="lead" />
      <p className="soft-light">
        An install, a refit or a purchase. The editors check each one and print it in Soundings without your name. No account needed.
      </p>
      <Link className="btn" href={helmHref({ panel: "soundings" })} scroll={false}>Send a cost</Link>
    </section>
  );
}

function ShopPanel({ o }: { o: Overview }) {
  return (
    <section className="panel panel-shop" aria-labelledby="p-shop">
      <PanelHead id="p-shop" kicker="For shops" title="Your signature" art="signature" />
      <Readout size="sm" label={o.shopWaiting === 1 ? "entry waiting" : "entries waiting"} value={o.shopWaiting} href={helmHref({ panel: "shop" })} tone={o.shopWaiting ? "alert" : undefined} />
      <p className="soft-light">Work your shop did, logged by the owner or captain and waiting for you to confirm.</p>
    </section>
  );
}

function EditorPanel({ o }: { o: Overview }) {
  const e = o.editor!;
  return (
    <section className="panel panel-editor" aria-labelledby="p-editor">
      <PanelHead
        id="p-editor"
        kicker="Editors"
        title="Editor's desk"
        action={<Link className="btn-ghost" href={helmHref({ panel: "editor" })} scroll={false}>Open</Link>}
      />
      <div className="readout-grid">
        <Readout size="sm" label="Reader costs" value={e.submissions} href={helmHref({ panel: "editor" })} tone={e.submissions ? "alert" : undefined} />
        <Readout size="sm" label="Sales on record" value={e.sales} href={helmHref({ panel: "editor" })} />
        <Readout size="sm" label="Listings tracked" value={e.listings} href={helmHref({ panel: "editor" })} />
        <Readout size="sm" label="Vessels watched" value={e.watched} href={helmHref({ panel: "uscg" })} />
      </div>
    </section>
  );
}
