import "server-only";

import { createHash } from "node:crypto";

import { getServerEnv } from "@/lib/env/server";

import { checkRateLimit } from "./rate-limit";

/**
 * Rate limit shared by every server instance (Upstash Redis REST, fixed window). Serverless
 * platforms run many short-lived instances, so the in-memory limiter alone does not protect a
 * deployment. Without Upstash (local development) or if Upstash is unreachable, it falls back to
 * the in-memory limiter rather than blocking customers.
 *
 * Keys are hashed: session tokens and IPs never leave the server in clear text.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ ok: boolean; retryAfterSec: number }> {
  const upstash = getServerEnv().services.upstash;
  if (!upstash) return checkRateLimit(key, limit, windowMs);
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const id = `rl:${createHash("sha256").update(key).digest("base64url").slice(0, 32)}:${bucket}`;
  try {
    const res = await fetch(`${upstash.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${upstash.token}`, "Content-Type": "application/json" },
      body: JSON.stringify([
        ["INCR", id],
        ["PEXPIRE", id, String(windowMs)],
      ]),
      cache: "no-store",
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}`);
    const [first] = (await res.json()) as { result?: number; error?: string }[];
    const count = Number(first?.result ?? 0);
    if (count > limit) {
      return { ok: false, retryAfterSec: Math.ceil(((bucket + 1) * windowMs - now) / 1000) };
    }
    return { ok: true, retryAfterSec: 0 };
  } catch (e) {
    console.warn("[rate-limit] Upstash unavailable, using local limiter:", (e as Error).message);
    return checkRateLimit(key, limit, windowMs);
  }
}
