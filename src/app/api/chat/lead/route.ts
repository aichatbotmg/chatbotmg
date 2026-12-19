import { findSession } from "@/features/chat/sessions";
import {
  isReasonableVisitDate,
  leadRequestSchema,
  normalizeIndianMobile,
  saveLead,
} from "@/features/leads/lead";
import { findWebsiteConfig } from "@/features/websites/registry";
import { isDatabaseConfigured, withRuntime } from "@/lib/db/runtime";
import { getServerEnv } from "@/lib/env/server";
import { clientIp } from "@/lib/security/rate-limit";
import { rateLimit } from "@/lib/security/shared-rate-limit";

const error = (status: number, code: string) =>
  Response.json({ error: code }, { status, headers: { "Cache-Control": "no-store" } });

/** Save a call-back / site-visit request from the chat widget. */
export async function POST(request: Request) {
  const env = getServerEnv();
  const parsed = leadRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return error(400, field === "consent" ? "consent_required" : "invalid_request");
  }
  const body = parsed.data;
  const site = findWebsiteConfig(body.site, env.appEnv);
  if (!site) return error(404, "unknown_site");
  if (!isDatabaseConfigured()) return error(503, "database_not_configured");

  const limit = await rateLimit(`lead-ip:${clientIp(request)}`, 5, 10 * 60_000);
  if (!limit.ok) return error(429, "rate_limited");

  const mobile = normalizeIndianMobile(body.mobile);
  if (!mobile) return error(400, "invalid_mobile");
  if (body.wantsSiteVisit && body.preferredDate && !isReasonableVisitDate(body.preferredDate)) {
    return error(400, "invalid_date");
  }

  const token = request.headers.get("x-chat-session") ?? "";
  const result = await withRuntime(async (tx) => {
    const session = await findSession(tx, token, site.siteKey);
    if (!session) return null;
    return saveLead(tx, {
      request: body,
      mobileE164: mobile,
      websiteId: session.websiteId,
      sessionId: session.id,
    });
  });
  if (!result) return error(401, "invalid_session");
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
