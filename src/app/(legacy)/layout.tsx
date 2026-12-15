import type { Metadata } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import "./legacy.css";

const display = localFont({
  src: "../../fonts/fira-code-latin-wght-normal.woff2",
  weight: "300 700",
  variable: "--font-display"
});

const sans = localFont({
  src: "../../fonts/space-grotesk-latin-wght-normal.woff2",
  weight: "300 700",
  variable: "--font-sans"
});

export const metadata: Metadata = {
  title: "File workspace | humanctl",
  description:
    "Local file workspace for earlier humanctl releases."
};

const themeInitScript = `
  (() => {
    try {
      const storedTheme = window.localStorage.getItem("humanctl-theme");
      const resolvedTheme =
        storedTheme === "light" || storedTheme === "dark"
          ? storedTheme
          : window.matchMedia("(prefers-color-scheme: light)").matches
            ? "light"
            : "dark";

      document.documentElement.dataset.theme = resolvedTheme;
      document.documentElement.style.colorScheme = resolvedTheme;
    } catch {}
  })();
`;

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${display.variable} ${sans.variable}`}>
        <Script id="humanctl-theme-init" strategy="beforeInteractive">
          {themeInitScript}
        </Script>
        {children}
      </body>
    </html>
  );
}
