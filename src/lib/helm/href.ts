// Every view on the site is a panel on the helm, addressed by the query string,
// so a drawer can be opened, shared and closed without leaving the page.

export const PANELS = ["hull", "register", "market", "search", "soundings", "shop", "editor", "uscg", "signin", "likes", "hulls", "vessel"] as const;
export type Panel = (typeof PANELS)[number];

export function isPanel(p: string | undefined): p is Panel {
  return !!p && (PANELS as readonly string[]).includes(p);
}

/** Panels whose contents need the wider drawer. */
export const WIDE_PANELS: readonly Panel[] = ["hull", "editor", "uscg", "hulls", "vessel"];

export function helmHref(params: { panel?: Panel; [key: string]: string | undefined } = {}): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") q.set(k, v);
  const s = q.toString();
  return s ? `/?${s}` : "/";
}
