import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The site, the docs and the old /app page each have their own root layout, so a 404 needs its own page.
  experimental: {
    globalNotFound: true,
  },
};

export default nextConfig;
