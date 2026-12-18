import { createHash, createHmac, randomBytes } from "node:crypto";

import type { TransactionSql } from "@/lib/db/connect";

const SESSION_TTL_HOURS = 12;
export const MAX_MESSAGES_PER_SESSION = 60;

let ephemeralSecret: string | undefined;

/** HMAC key for hashing IPs. Live mode requires SESSION_SIGNING_SECRET; mock mode uses a per-process key. */
export function hashingSecret(configured: string | undefined): string {
  ephemeralSecret ??= randomBytes(32).toString("hex");
  return configured ?? ephemeralSecret;
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const hashIp = (ip: string, secret: string) =>
  createHmac("sha256", secret).update(ip).digest("hex");

export interface ChatSession {
  id: string;
  websiteId: string;
  messageCount: number;
  blockedUntil: Date | null;
}

/** Opaque random token; only its SHA-256 hash is stored. Kept in iframe memory, not cookies. */
export async function createSession(tx: TransactionSql, siteKey: string, ipHash: string | null) {
  const [site] = await tx<
    { id: string }[]
  >`select id from public.websites where site_key = ${siteKey} and is_active`;
  if (!site) return null;
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600_000);
  await tx`
    insert into public.chat_sessions (website_id, token_hash, ip_hash, expires_at)
    values (${site.id}, ${hashToken(token)}, ${ipHash}, ${expiresAt})`;
  return { token, expiresAt };
}

export async function findSession(
  tx: TransactionSql,
  token: string,
  siteKey: string,
): Promise<ChatSession | null> {
  const [row] = await tx<
    { id: string; website_id: string; message_count: number; blocked_until: Date | null }[]
  >`
    select s.id, s.website_id, s.message_count, s.blocked_until
    from public.chat_sessions s join public.websites w on w.id = s.website_id
    where s.token_hash = ${hashToken(token)} and w.site_key = ${siteKey} and s.expires_at > now()`;
  return row
    ? {
        id: row.id,
        websiteId: row.website_id,
        messageCount: row.message_count,
        blockedUntil: row.blocked_until,
      }
    : null;
}

export async function recordTurn(
  tx: TransactionSql,
  args: {
    session: ChatSession;
    question: string;
    answer: string;
    language: string;
    intent: string;
    routeLevel: number;
    provider: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    latencyMs: number;
    requestId: string;
    status: "success" | "error" | "timeout";
  },
) {
  await tx`
    insert into public.chat_messages (session_id, role, content, language, intent, route_level, request_id)
    values (${args.session.id}, 'user', ${args.question}, ${args.language}, ${args.intent}, ${args.routeLevel}, ${args.requestId})`;
  if (args.answer) {
    await tx`
      insert into public.chat_messages
        (session_id, role, content, route_level, provider, model_id, input_tokens, output_tokens, latency_ms, request_id)
      values (${args.session.id}, 'assistant', ${args.answer}, ${args.routeLevel}, ${args.provider}, ${args.modelId},
              ${args.inputTokens}, ${args.outputTokens}, ${Math.round(args.latencyMs)}, ${args.requestId})`;
  }
  if (args.routeLevel > 0) {
    await tx`
      insert into public.ai_usage_logs
        (request_id, session_id, website_id, purpose, provider, model_id, input_tokens, output_tokens, latency_ms, status)
      values (${args.requestId}, ${args.session.id}, ${args.session.websiteId}, 'chat_standard', ${args.provider},
              ${args.modelId}, ${args.inputTokens}, ${args.outputTokens}, ${Math.round(args.latencyMs)}, ${args.status})`;
  }
  await tx`
    update public.chat_sessions
    set message_count = message_count + 1, last_active_at = now()
    where id = ${args.session.id}`;
}
