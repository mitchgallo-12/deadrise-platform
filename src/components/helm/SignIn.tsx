import { sendLink } from "@/app/login/actions";

/** Email-link sign-in, used in the Marina panel and in any drawer that needs an account. */
export function SignInForm({ next, compact = false }: { next: string; compact?: boolean }) {
  return (
    <form action={sendLink} className={compact ? "signin signin-compact" : "signin"}>
      <input type="hidden" name="next" value={next} />
      <label>
        <span className={compact ? "kicker" : undefined}>Email</span>
        <input name="email" type="email" required autoComplete="email" placeholder="you@example.com" />
      </label>
      <button type="submit">Send the link</button>
    </form>
  );
}
