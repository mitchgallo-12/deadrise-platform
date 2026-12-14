/** Only allow redirects to paths on this site, never to another host. */
export function safeNext(next: string | null | undefined, fallback = "/marina"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
