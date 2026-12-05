import type { Metadata } from "next";
import Link from "next/link";
import "@/app/(site)/site.css";

export const metadata: Metadata = { title: "Not found · humanctl" };

export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body>
        <main className="wrap center" style={{ padding: "22vh 0", textAlign: "center" }}>
          <p className="kicker">404</p>
          <h1 className="h2">This page is not here.</h1>
          <p className="lede">
            <Link className="link" href="/">
              <span>Go to humanctl.com</span>
            </Link>
          </p>
        </main>
      </body>
    </html>
  );
}
