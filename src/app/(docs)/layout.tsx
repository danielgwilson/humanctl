import { Metrics } from "@/components/site/metrics";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./docs.css";
import "./search.css";
import "./prose.css";

/* Self-hosted so the build never fetches Google Fonts (a fetched font failed a production build on 2026-12-05). */
const inter = localFont({
  src: "../../fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://humanctl.com"),
  title: { default: "Docs · humanctl", template: "%s · humanctl docs" },
  description:
    "How humanctl works: run the server, link your machines, and let Claude Code, Codex and any script post to your feed and put boards for you to swipe.",
  openGraph: { siteName: "humanctl", type: "website" },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1c1e" },
  ],
};

/** The docs' own root layout: its CSS loads only here, so nothing in it reaches the homepage or /app. */
export default function DocsRootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Metrics />
        {children}
      </body>
    </html>
  );
}
