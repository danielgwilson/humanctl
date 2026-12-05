import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { IconSprite } from "@/components/app-ui/icons";
import "@/components/app-ui/app-ui.css";
import "./site.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const title = "humanctl: a feed and boards for your agents";
const description =
  "Claude Code, Codex and any script post results, questions and boards to one feed on your phone. You answer in a tap, and the agent hears it in about a second.";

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
        <IconSprite />
        {children}
      </body>
    </html>
  );
}
