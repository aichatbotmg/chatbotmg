import type { NextConfig } from "next";
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from "next/constants";

import { parseServerEnv } from "./src/lib/env/schema";
import { buildCsp, COMMON_SECURITY_HEADERS } from "./src/lib/security/headers";

const VALIDATED_PHASES = new Set([
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
]);

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // Everything except the embeddable chat iframe must never be framed.
        // /embed/* gets a per-site frame-ancestors policy from src/proxy.ts.
        source: "/:path((?!embed(?:/|$)).*)",
        headers: [
          ...COMMON_SECURITY_HEADERS,
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: buildCsp("frame-ancestors 'none'") },
        ],
      },
      {
        source: "/embed/:path*",
        headers: [...COMMON_SECURITY_HEADERS],
      },
      {
        // Stable, backward-compatible loader URL. Short browser cache so improvements reach
        // host websites quickly without the host developer changing anything.
        source: "/widget.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=300, stale-while-revalidate=86400" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
    ];
  },
};

export default function config(phase: string): NextConfig {
  // Fail the build early if the environment is invalid (e.g. mock mode on a production
  // deployment). The same validation runs again at server start in src/instrumentation.ts.
  // `next typegen` loads the config with the production-build phase, so it is excluded by name.
  const isTypegen = process.argv.includes("typegen");
  if (VALIDATED_PHASES.has(phase) && !isTypegen) parseServerEnv(process.env);
  return nextConfig;
}
