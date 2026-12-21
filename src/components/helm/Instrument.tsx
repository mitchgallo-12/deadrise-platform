"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type ReactNode } from "react";

/**
 * One instrument on the helm. A tile turns over when clicked, to show its
 * back: the latest of the log and the way into it. A row shows a little more
 * in place instead. A double click, or Open, brings up the full drawer
 * beside the console.
 */
export function Instrument({
  href,
  title,
  kicker,
  peek,
  plate,
  active = false,
  variant = "tile",
  children,
}: {
  href: string;
  title: ReactNode;
  kicker?: ReactNode;
  peek?: ReactNode;
  /** A drawing or photograph across the top of a tile's face. */
  plate?: ReactNode;
  active?: boolean;
  variant?: "tile" | "row";
  children?: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const peekId = useId();
  const toggle = () => setOpen((o) => !o);
  const name = typeof title === "string" ? title : "";

  const shared = {
    onDoubleClick: () => router.push(href, { scroll: false }),
    // Stop a double click from selecting the text under the pointer.
    onMouseDown: (e: React.MouseEvent) => {
      if (e.detail > 1) e.preventDefault();
    },
  };

  if (variant === "tile") {
    return (
      <article className={`inst inst-tile${open ? " is-flipped" : ""}${active ? " is-active" : ""}`} {...shared}>
        <div className="flip">
          <div className="face face-front" inert={open}>
            {plate && (
              <div className="plate" onClick={toggle}>
                {plate}
              </div>
            )}
            <div className="face-body">
              <button type="button" className="inst-head" onClick={toggle} aria-controls={peekId}>
                {kicker && <span className="eyebrow">{kicker}</span>}
                <span className="inst-title">{title}</span>
              </button>
              {children && (
                <div className="inst-glance" onClick={toggle}>
                  {children}
                </div>
              )}
            </div>
          </div>
          <div className="face face-back" id={peekId} inert={!open} onClick={(e) => e.target === e.currentTarget && toggle()}>
            {kicker && <span className="eyebrow">{kicker}</span>}
            <span className="inst-title">{title}</span>
            <div className="face-peek">{peek}</div>
            <Link className="btn face-open" href={href} scroll={false}>
              Open her record<span className="sr"> for {name}</span>
            </Link>
          </div>
        </div>
        <button
          type="button"
          className="turn"
          aria-expanded={open}
          aria-controls={peekId}
          aria-label={open ? `Turn ${name} back over` : `Turn ${name} over`}
          onClick={toggle}
        >
          <svg viewBox="0 0 24 24" aria-hidden focusable="false">
            <path d="M5 12h14M12 5v14" />
          </svg>
        </button>
      </article>
    );
  }

  return (
    <article className={`inst inst-${variant}${open ? " is-peeking" : ""}${active ? " is-active" : ""}`} {...shared}>
      <button
        type="button"
        className="inst-head"
        aria-expanded={peek ? open : undefined}
        aria-controls={peek ? peekId : undefined}
        onClick={toggle}
      >
        {kicker && <span className="kicker">{kicker}</span>}
        <span className="inst-title">{title}</span>
      </button>
      {children && (
        <div className="inst-glance" onClick={toggle}>
          {children}
        </div>
      )}
      {peek && open && (
        <div className="inst-peek" id={peekId}>
          {peek}
        </div>
      )}
      <Link className="inst-open" href={href} scroll={false}>
        Open<span className="sr"> {name}</span>
      </Link>
    </article>
  );
}
