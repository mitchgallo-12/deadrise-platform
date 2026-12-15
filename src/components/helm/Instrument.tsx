"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";

/**
 * One instrument on the helm. A click shows a little more in place; a double
 * click, or the Open link, brings up the full drawer beside the console.
 */
export function Instrument({
  href,
  title,
  kicker,
  peek,
  active = false,
  variant = "tile",
  children,
}: {
  href: string;
  title: ReactNode;
  kicker?: ReactNode;
  peek?: ReactNode;
  active?: boolean;
  variant?: "tile" | "row";
  children?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const peekId = useId();

  return (
    <article
      className={`inst inst-${variant}${open ? " is-peeking" : ""}${active ? " is-active" : ""}`}
      onDoubleClick={() => router.push(href, { scroll: false })}
      // Stop a double click from selecting the text under the pointer.
      onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
    >
      <button
        type="button"
        className="inst-head"
        aria-expanded={peek ? open : undefined}
        aria-controls={peek ? peekId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {kicker && <span className="kicker">{kicker}</span>}
        <span className="inst-title">{title}</span>
      </button>
      {children && (
        <div className="inst-glance" onClick={() => setOpen((o) => !o)}>
          {children}
        </div>
      )}
      {peek && open && (
        <div className="inst-peek" id={peekId}>
          {peek}
        </div>
      )}
      <Link className="inst-open" href={href} scroll={false}>
        Open<span className="sr"> {typeof title === "string" ? title : ""}</span>
      </Link>
    </article>
  );
}
