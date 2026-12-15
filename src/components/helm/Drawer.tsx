"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/** The chart table: detail opened beside the console, closed with Esc. */
export function Drawer({
  kicker,
  title,
  closeHref,
  wide = false,
  children,
}: {
  kicker?: string;
  title: string;
  closeHref: string;
  wide?: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [title]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") router.push(closeHref, { scroll: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeHref, router]);

  return (
    <>
      <Link className="drawer-scrim" href={closeHref} scroll={false} aria-hidden tabIndex={-1} />
      <aside className={`drawer${wide ? " drawer-wide" : ""}`} aria-labelledby="drawer-title">
        <header className="drawer-head">
          <div>
            {kicker && <div className="kicker">{kicker}</div>}
            <h2 id="drawer-title" ref={heading} tabIndex={-1}>
              {title}
            </h2>
          </div>
          <Link className="drawer-close" href={closeHref} scroll={false}>
            Close <kbd>Esc</kbd>
          </Link>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}
