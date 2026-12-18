/**
 * Security header helpers shared by next.config.ts and src/proxy.ts.
 * Kept dependency-free so the proxy stays fast.
 */

/** `frame-ancestors` for the chat iframe: only the site's exact allowed origins. */
export function frameAncestorsFor(allowedOrigins: readonly string[]): string {
  return allowedOrigins.length === 0
    ? "frame-ancestors 'none'"
    : `frame-ancestors ${allowedOrigins.join(" ")}`;
}

/** Baseline CSP directives that are safe for every route. A full nonce-based script-src
 *  policy is added in Phase 8 once the chat UI's script needs are final. */
export const BASE_CSP_DIRECTIVES = [
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
] as const;

export function buildCsp(frameAncestors: string): string {
  return [...BASE_CSP_DIRECTIVES, frameAncestors].join("; ");
}

export const COMMON_SECURITY_HEADERS: ReadonlyArray<{ key: string; value: string }> = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];
