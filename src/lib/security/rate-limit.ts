/**
 * In-memory sliding-window rate limiter for LOCAL DEVELOPMENT ONLY. It resets on restart and is
 * per-process, so it does not protect a multi-instance deployment. Production uses Upstash
 * (required by env validation when APP_ENV=production; Phase 8).
 */
const buckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: boolean; retryAfterSec: number } {
  const now = Date.now();
  const hits = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    buckets.set(key, hits);
    return { ok: false, retryAfterSec: Math.ceil((windowMs - (now - hits[0]!)) / 1000) };
  }
  hits.push(now);
  buckets.set(key, hits);
  if (buckets.size > 10_000) buckets.clear(); // bound memory in long dev sessions
  return { ok: true, retryAfterSec: 0 };
}

/** Client IP as reported by the platform proxy (Vercel sets x-forwarded-for). */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
