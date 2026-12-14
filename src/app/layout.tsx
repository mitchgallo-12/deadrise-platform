import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Deadrise", template: "%s · Deadrise" },
  description: "Deadrise, A Maritime Journal. Hull records, signed service logs and market notes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=EB+Garamond:ital,wght@0,400;0,500;1,400&family=Raleway:wght@500&display=swap"
        />
      </head>
      <body>
        <header className="site">
          <div className="in">
            <Link className="mark" href="/">
              DEADRISE
            </Link>
            <nav aria-label="Main">
              <Link href="/marina">The Marina</Link>
              <Link href="/search">Search the log</Link>
              <Link href="/market">Market</Link>
              <Link href="/submit">Send a cost</Link>
              <Link href="/shop">For shops</Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
