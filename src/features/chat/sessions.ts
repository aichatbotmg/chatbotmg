import { createHash, createHmac, randomBytes } from "node:crypto";

import type { TransactionSql } from "@/lib/db/connect";

const SESSION_TTL_HOURS = 12;
export const MAX_MESSAGES_PER_SESSION = 60;
/** Earlier messages sent to the model as conversation context. */
export const HISTORY_MESSAGES = 8;
/** Long earlier answers are shortened in the context to keep the prompt small. */
const HISTORY_MAX_CHARS = 1200;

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
  if (!token) return null;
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

export interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * The conversation so far, from the database (oldest first). The client's copy of the
 * conversation is never trusted: a forged "assistant" message could otherwise steer the model.
 */
export async function loadHistory(
  tx: TransactionSql,
  sessionId: string,
  limit = HISTORY_MESSAGES,
): Promise<HistoryMessage[]> {
  const rows = await tx<{ role: "user" | "assistant"; content: string }[]>`
    select role, content from (
      select id, role, content from public.chat_messages
      where session_id = ${sessionId} and role in ('user', 'assistant')
      order by id desc limit ${limit}
    ) recent order by id`;
  return rows.map((r) => ({
    role: r.role,
    content:
      r.role === "assistant" && r.content.length > HISTORY_MAX_CHARS
        ? `${r.content.slice(0, HISTORY_MAX_CHARS)}…`
        : r.content,
  }));
}

export interface PriceVersion {
  id: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion: number | null;
}

/** Current admin-configured price for a model (estimates only, never invoices). */
export async function findPrice(
  tx: TransactionSql,
  provider: string,
  modelId: string,
): Promise<PriceVersion | null> {
  const [row] = await tx<{ id: string; input: string; output: string; cached: string | null }[]>`
    select id, input_usd_per_million as input, output_usd_per_million as output,
           cached_input_usd_per_million as cached
    from public.ai_pricing_versions
    where provider = ${provider} and model_id = ${modelId} and effective_from <= current_date
    order by effective_from desc limit 1`;
  return row
    ? {
        id: row.id,
        inputPerMillion: Number(row.input),
        outputPerMillion: Number(row.output),
        cachedInputPerMillion: row.cached === null ? null : Number(row.cached),
      }
    : null;
}

export function estimateCostUsd(
  price: PriceVersion | null,
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens: number },
): number | null {
  if (!price) return null;
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
  const fresh = usage.inputTokens - cached;
  const cachedRate = price.cachedInputPerMillion ?? price.inputPerMillion;
  const cost =
    (fresh * price.inputPerMillion +
      cached * cachedRate +
      usage.outputTokens * price.outputPerMillion) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Estimated AI spend (USD) since a point in time. Runs as a SECURITY DEFINER function. */
export async function spendSince(tx: TransactionSql, since: Date): Promise<number> {
  const [row] = await tx<
    { total: string | null }[]
  >`select public.ai_spend_since(${since}) as total`;
  return Number(row?.total ?? 0);
}

export type GapReason = "no_knowledge" | "low_confidence" | "out_of_scope";

export interface TurnUsage {
  purpose: "chat_standard" | "chat_complex";
  provider: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  reasoningTokens: number;
  estimatedCostUsd: number | null;
  pricingVersionId: string | null;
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
    latencyMs: number;
    requestId: string;
    status: "success" | "error" | "timeout" | "budget_blocked";
    /** Present when a model was called. */
    usage: TurnUsage | null;
    /** Query embedding cost (retrieval), when an embedding call was made. */
    embedding: { modelId: string; provider: string; tokens: number } | null;
    gap: GapReason | null;
  },
): Promise<{ assistantMessageId: bigint | null }> {
  await tx`
    insert into public.chat_messages (session_id, role, content, language, intent, route_level, request_id)
    values (${args.session.id}, 'user', ${args.question}, ${args.language}, ${args.intent}, ${args.routeLevel}, ${args.requestId})`;
  let assistantMessageId: bigint | null = null;
  if (args.answer) {
    const [row] = await tx<{ id: bigint }[]>`
      insert into public.chat_messages
        (session_id, role, content, route_level, provider, model_id, input_tokens, output_tokens, latency_ms, request_id)
      values (${args.session.id}, 'assistant', ${args.answer}, ${args.routeLevel}, ${args.usage?.provider ?? "none"},
              ${args.usage?.modelId ?? "level" + String(args.routeLevel)}, ${args.usage?.inputTokens ?? 0},
              ${args.usage?.outputTokens ?? 0}, ${Math.round(args.latencyMs)}, ${args.requestId})
      returning id`;
    assistantMessageId = row?.id ?? null;
  }
  if (args.usage) {
    const u = args.usage;
    await tx`
      insert into public.ai_usage_logs
        (request_id, session_id, website_id, purpose, provider, model_id, input_tokens, output_tokens,
         cached_input_tokens, reasoning_tokens, latency_ms, estimated_cost_usd, pricing_version_id, status)
      values (${args.requestId}, ${args.session.id}, ${args.session.websiteId}, ${u.purpose}, ${u.provider},
              ${u.modelId}, ${u.inputTokens}, ${u.outputTokens}, ${u.cachedInputTokens}, ${u.reasoningTokens},
              ${Math.round(args.latencyMs)}, ${u.estimatedCostUsd}, ${u.pricingVersionId}, ${args.status})`;
  }
  if (args.embedding && args.embedding.tokens > 0) {
    const price = await findPrice(tx, args.embedding.provider, args.embedding.modelId);
    await tx`
      insert into public.ai_usage_logs
        (request_id, session_id, website_id, purpose, provider, model_id, input_tokens, output_tokens,
         estimated_cost_usd, pricing_version_id, status)
      values (${args.requestId}, ${args.session.id}, ${args.session.websiteId}, 'embedding', ${args.embedding.provider},
              ${args.embedding.modelId}, ${args.embedding.tokens}, 0,
              ${estimateCostUsd(price, { inputTokens: args.embedding.tokens, outputTokens: 0, cachedInputTokens: 0 })},
              ${price?.id ?? null}, 'success')`;
  }
  if (args.gap) {
    await tx`
      insert into public.unanswered_questions (website_id, session_id, message_id, question, reason)
      values (${args.session.websiteId}, ${args.session.id}, ${assistantMessageId}, ${args.question}, ${args.gap})`;
  }
  await tx`
    update public.chat_sessions
    set message_count = message_count + 1, last_active_at = now()
    where id = ${args.session.id}`;
  return { assistantMessageId };
}

// Phrases the assistant uses when the knowledge does not cover a question (English, Hinglish,
// Hindi). Used only to flag the question for review in the admin panel.
const NOT_AVAILABLE =
  /(not available (yet|right now|at the moment)|isn't available|is not (yet )?available|aren't available|are not (yet )?available|(don't|do not) have (that|this|the|any|specific) (information|details?|data)|not (yet )?(been )?published|no (verified|approved|published) (information|details?|pricing|price)|(connect|put) you (in touch )?with (our|the) sales team|uplabdh nahi|jaankari nahi|उपलब्ध नहीं|जानकारी नहीं)/i;
const OUT_OF_SCOPE = /only help with (questions about )?mahavir group|sirf mahavir group/i;

export function detectGap(answer: string, knowledgeFound: boolean): GapReason | null {
  if (OUT_OF_SCOPE.test(answer)) return "out_of_scope";
  if (!knowledgeFound) return "no_knowledge";
  if (NOT_AVAILABLE.test(answer)) return "low_confidence";
  return null;
}
