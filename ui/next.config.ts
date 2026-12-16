import type { NextConfig } from "next";
import path from "node:path";

const apiOrigin = (process.env.API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    root: path.resolve(__dirname),
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
      {
        source: "/outputs/:path*",
        destination: `${apiOrigin}/outputs/:path*`,
      },
    ];
  },
};

export default nextConfig;
