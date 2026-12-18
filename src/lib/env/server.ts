import "server-only";

import { parseServerEnv, type ServerEnv } from "./schema";

let cached: ServerEnv | undefined;

/**
 * Validated server configuration. Throws on invalid configuration so a misconfigured
 * deployment fails loudly at startup (see src/instrumentation.ts) instead of serving traffic.
 */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** Test helper: forget the memoised configuration. */
export function resetServerEnvForTests(): void {
  cached = undefined;
}
