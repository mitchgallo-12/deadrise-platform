import Link from "next/link";

export default function Home() {
  return (
    <>
      <h1>Deadrise</h1>
      <p className="soft" style={{ maxWidth: "62ch" }}>
        The working side of the journal. Owners and captains keep a log of their boats, the shops that do the work sign
        each entry, and the market notes in Chart are built from sold figures that brokers agree to share.
      </p>
      <div className="grid" style={{ marginTop: 24 }}>
        <div className="card">
          <h3>The Marina</h3>
          <p>Register your boat and keep its service log.</p>
          <Link href="/marina">Open the Marina</Link>
        </div>
        <div className="card">
          <h3>Search the log</h3>
          <p>What signed jobs cost, by engine and equipment.</p>
          <Link href="/search">Search</Link>
        </div>
        <div className="card">
          <h3>Market</h3>
          <p>Value ranges by length, with how many sales stand behind each one.</p>
          <Link href="/market">See the ranges</Link>
        </div>
        <div className="card">
          <h3>Send a cost</h3>
          <p>An install, a refit or a purchase, for Soundings.</p>
          <Link href="/submit">Send one</Link>
        </div>
      </div>
    </>
  );
}
