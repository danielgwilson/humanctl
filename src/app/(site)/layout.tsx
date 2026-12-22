import { Metrics } from "@/components/site/metrics";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { IconSprite } from "@/components/app-ui/icons";
import "@/components/app-ui/app-ui.css";
import "./site.css";

/* Self-hosted so the build never fetches Google Fonts (a fetched font failed a production build on 2026-12-05). */
const inter = localFont({
  src: "../../fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

const title = "humanctl: a feed and boards for your agents";
const description =
  "Your agents bring their work and questions to one feed on your phone or laptop. Add a condition, tap a choice and see the result.";

export const metadata: Metadata = {
  metadataBase: new URL("https://humanctl.com"),
  title,
  description,
  openGraph: { title, description, url: "https://humanctl.com", siteName: "humanctl", type: "website" },
  twitter: { card: "summary_large_image", title, description },
  alternates: { canonical: "/" },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1c1e" },
  ],
};

export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={inter.variable}>
      <body>
        <Metrics />
        <IconSprite />
        {children}
      </body>
    </html>
  );
}
