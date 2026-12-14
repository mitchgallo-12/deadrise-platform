import { sendLink } from "./actions";

export const metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; sent?: string; error?: string }> }) {
  const { next = "/marina", sent, error } = await searchParams;
  return (
    <div style={{ maxWidth: 460 }}>
      <h1>Sign in</h1>
      {sent ? (
        <p className="flash">Check your email for a sign-in link. It works once and expires within the hour.</p>
      ) : (
        <>
          <p className="soft">We send a one-time link to your email. There is no password to keep.</p>
          {error && <p className="flash">{error}</p>}
          <form action={sendLink} className="grid">
            <input type="hidden" name="next" value={next} />
            <label>
              Email
              <input name="email" type="email" required autoComplete="email" />
            </label>
            <div>
              <button type="submit">Send the link</button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
