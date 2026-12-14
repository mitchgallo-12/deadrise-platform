import { JOB_CATEGORIES } from "@/lib/segments";
import { sendCost } from "./actions";

export const metadata = { title: "Send a cost" };

export default async function Submit({ searchParams }: { searchParams: Promise<{ msg?: string; sent?: string }> }) {
  const { msg, sent } = await searchParams;
  return (
    <div style={{ maxWidth: 720 }}>
      <h1>Tell us what you paid</h1>
      <p className="soft">
        Soundings runs reader-sent costs in each issue. Send an install, a refit or a purchase and the editors will check it
        and add it to the record without your name. You don&apos;t need an account.
      </p>
      {sent && <p className="flash">Thank you. It goes to the Soundings editor.</p>}
      {msg && <p className="flash">{msg}</p>}
      <form action={sendCost} className="card grid">
        <label style={{ gridColumn: "1 / -1" }}>What it was<input name="what" required minLength={3} maxLength={300} placeholder="Seakeeper 16 install" /></label>
        <label>
          Category
          <select name="category" defaultValue="other">
            {JOB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>The boat<input name="boat" placeholder="2016 61 ft convertible" maxLength={120} /></label>
        <label>Cost, $<input name="cost_usd" inputMode="decimal" /></label>
        <label>Shop and town<input name="shop_and_town" maxLength={160} /></label>
        <label>Email, if we may ask a question<input name="contact_email" type="email" autoComplete="email" /></label>
        <div style={{ alignSelf: "end" }}><button type="submit">Send it</button></div>
      </form>
    </div>
  );
}
