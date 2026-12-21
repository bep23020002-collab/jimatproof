import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The readings CSVs are read at build/request time from ./data.
  outputFileTracingIncludes: { "/**": ["./data/**/*"] },
};

export default nextConfig;
