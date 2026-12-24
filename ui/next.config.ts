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
  async headers() {
    return [
      {
        // Model chunks are named after their SHA-256 hash, so they never change:
        // browsers can keep them for a year and skip the 160 MB download next time.
        source: "/models/imgly/:file([0-9a-f]{64})",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/models/imgly/resources.json",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600" }],
      },
      {
        // Cross-origin isolation lets the AI model use several CPU threads
        // (SharedArrayBuffer). "credentialless" keeps Google Fonts working without
        // extra headers. Browsers that don't support it simply run single-threaded.
        source: "/editing",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
};

export default nextConfig;
