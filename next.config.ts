import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No dev badge in screenshots and the video.
  devIndicators: false,
  // The readings CSVs are read at build/request time from ./data.
  outputFileTracingIncludes: { "/**": ["./data/**/*"] },
};

export default nextConfig;
