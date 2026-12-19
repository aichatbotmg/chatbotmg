import { z } from "zod";

import { createSession, hashIp, hashingSecret } from "@/features/chat/sessions";
import { findWebsiteConfig } from "@/features/websites/registry";
import { siteKeySchema } from "@/features/websites/schema";
import { isDatabaseConfigured, withRuntime } from "@/lib/db/runtime";
import { getServerEnv } from "@/lib/env/server";
import { clientIp } from "@/lib/security/rate-limit";
import { rateLimit } from "@/lib/security/shared-rate-limit";

const bodySchema = z.object({ site: siteKeySchema }).strict();

/** Issue a short-lived chat session token for a website. */
export async function POST(request: Request) {
  const env = getServerEnv();
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_request" }, { status: 400 });
  if (!findWebsiteConfig(parsed.data.site, env.appEnv)) {
    return Response.json({ error: "unknown_site" }, { status: 404 });
  }
  if (!isDatabaseConfigured()) {
    return Response.json({ error: "database_not_configured" }, { status: 503 });
  }
  const ip = clientIp(request);
  const limit = await rateLimit(`session:${ip}`, 10, 60_000);
  if (!limit.ok) {
    return Response.json(
      { error: "rate_limited" },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }
  const session = await withRuntime((tx) =>
    createSession(tx, parsed.data.site, hashIp(ip, hashingSecret(env.sessionSigningSecret))),
  );
  if (!session) return Response.json({ error: "unknown_site" }, { status: 404 });
  return Response.json(
    { token: session.token, expiresAt: session.expiresAt.toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
