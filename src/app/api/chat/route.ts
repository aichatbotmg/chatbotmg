import { randomUUID } from "node:crypto";

import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ModelMessage,
  type UIMessage,
  type UIMessageStreamWriter,
} from "ai";
import { z } from "zod";

import { prepareTurn, type LeadFormHint } from "@/features/chat/engine";
import {
  detectGap,
  estimateCostUsd,
  findPrice,
  findSession,
  loadHistory,
  MAX_MESSAGES_PER_SESSION,
  recordTurn,
  spendSince,
  type TurnUsage,
} from "@/features/chat/sessions";
import { detectLanguage } from "@/features/knowledge/normalize";
import { findWebsiteConfig } from "@/features/websites/registry";
import { siteKeySchema } from "@/features/websites/schema";
import { getAiModels } from "@/lib/ai/server";
import { isDatabaseConfigured, withRuntime } from "@/lib/db/runtime";
import { getServerEnv } from "@/lib/env/server";
import { clientIp } from "@/lib/security/rate-limit";
import { rateLimit } from "@/lib/security/shared-rate-limit";

// Only the newest message is read from the request; the conversation context comes from the
// database, so a client cannot inject fake earlier turns.
const bodySchema = z.object({
  site: siteKeySchema,
  messages: z
    .array(
      z
        .object({
          id: z.string(),
          role: z.enum(["user", "assistant"]),
          parts: z.array(z.unknown()),
        })
        .passthrough(),
    )
    .min(1)
    .max(80),
});

function textOf(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join("")
    .trim();
}

const error = (status: number, code: string, headers?: HeadersInit) =>
  Response.json({ error: code }, { status, headers });

const BUSY_TEXT =
  "Our assistant is very busy right now. Please use the **Request a call back** button below, or contact our sales team directly, and we'll help you personally.";

/** Start of the current day and month in India (budgets follow the business's calendar). */
function budgetWindows(now = new Date()): { day: Date; month: Date } {
  const istOffsetMs = 330 * 60_000;
  const ist = new Date(now.getTime() + istOffsetMs);
  const day = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - istOffsetMs;
  const month = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - istOffsetMs;
  return { day: new Date(day), month: new Date(month) };
}

function writeText(writer: UIMessageStreamWriter, text: string) {
  writer.write({ type: "start" });
  writer.write({ type: "text-start", id: "direct" });
  writer.write({ type: "text-delta", id: "direct", delta: text });
  writer.write({ type: "text-end", id: "direct" });
}

function writeLeadForm(writer: UIMessageStreamWriter, hint: LeadFormHint | null) {
  if (hint) writer.write({ type: "data-lead-form", id: "lead-form", data: hint });
}

export async function POST(request: Request) {
  const started = performance.now();
  const requestId = randomUUID();
  const env = getServerEnv();

  // ---- Layer 1: request validation -------------------------------------------------
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return error(400, "invalid_request");
  const site = findWebsiteConfig(parsed.data.site, env.appEnv);
  if (!site) return error(404, "unknown_site");
  if (!isDatabaseConfigured()) return error(503, "database_not_configured");

  const token = request.headers.get("x-chat-session") ?? "";
  const [ipLimit, tokenLimit] = await Promise.all([
    rateLimit(`chat-ip:${clientIp(request)}`, 30, 60_000),
    rateLimit(`chat-session:${token}`, 12, 60_000),
  ]);
  if (!ipLimit.ok || !tokenLimit.ok) {
    return error(429, "rate_limited", {
      "Retry-After": String(Math.max(ipLimit.retryAfterSec, tokenLimit.retryAfterSec)),
    });
  }

  const messages = parsed.data.messages as unknown as UIMessage[];
  const last = messages.at(-1);
  const question = last && last.role === "user" ? textOf(last) : "";
  if (!question) return error(400, "empty_message");
  if (question.length > env.chat.maxMessageChars) return error(413, "message_too_long");

  const session = await withRuntime((tx) => findSession(tx, token, site.siteKey));
  if (!session) return error(401, "invalid_session");
  if (session.blockedUntil && session.blockedUntil > new Date())
    return error(429, "temporarily_blocked");
  if (session.messageCount >= MAX_MESSAGES_PER_SESSION) return error(429, "session_limit_reached");

  // ---- Routing + retrieval ------------------------------------------------------------
  const models = getAiModels();
  const { history, overBudget } = await withRuntime(async (tx) => {
    const h = await loadHistory(tx, session.id);
    let blocked = false;
    const dailyLimit = env.ai.dailySpendLimitUsd;
    const monthlyLimit = env.ai.monthlySpendLimitUsd;
    if (dailyLimit !== undefined || monthlyLimit !== undefined) {
      const w = budgetWindows();
      if (dailyLimit !== undefined && (await spendSince(tx, w.day)) >= dailyLimit) blocked = true;
      if (!blocked && monthlyLimit !== undefined && (await spendSince(tx, w.month)) >= monthlyLimit)
        blocked = true;
    }
    return { history: h, overBudget: blocked };
  });

  const turn = await withRuntime((tx) =>
    prepareTurn(tx, models, {
      question,
      earlierUserMessages: history.filter((m) => m.role === "user").map((m) => m.content),
      assistantName: site.displayName,
      siteDefaultProjectSlug: site.defaultProjectSlug,
      siteName: site.name,
      retrievalLimit: env.chat.retrievalMaxChunks,
      includesPreliminary: env.allowPreliminaryKnowledge,
    }),
  );
  const language = detectLanguage(question);
  const embedding =
    turn.kind === "generate"
      ? { modelId: models.embedding.id, provider: models.provider, tokens: turn.embeddingTokens }
      : null;

  const persist = (args: {
    answer: string;
    status: "success" | "error" | "timeout" | "budget_blocked";
    usage: TurnUsage | null;
    gap: ReturnType<typeof detectGap>;
  }) =>
    withRuntime((tx) =>
      recordTurn(tx, {
        session,
        question,
        language,
        intent: turn.kind === "direct" ? turn.intent : "knowledge_query",
        routeLevel: turn.routeLevel,
        latencyMs: performance.now() - started,
        requestId,
        embedding,
        ...args,
      }),
    ).catch((e: unknown) => console.error(`[chat ${requestId}] failed to record turn`, e));

  const stream = createUIMessageStream({
    async execute({ writer }) {
      if (turn.kind === "direct" || overBudget) {
        const text = turn.kind === "direct" ? turn.text : BUSY_TEXT;
        writeText(writer, text);
        writeLeadForm(
          writer,
          turn.kind === "direct" ? turn.leadForm : { projectSlug: null, projectName: null },
        );
        writer.write({ type: "finish" });
        await persist({
          answer: text,
          status: turn.kind === "direct" ? "success" : "budget_blocked",
          usage: null,
          gap: null,
        });
        return;
      }

      const ref = turn.routeLevel === 3 ? models.complex : models.chat;
      const purpose = turn.routeLevel === 3 ? "chat_complex" : "chat_standard";
      const modelMessages: ModelMessage[] = [
        ...history.map((m) => ({ role: m.role, content: m.content }) as ModelMessage),
        { role: "user", content: question },
      ];
      writer.write({ type: "start" });
      writeLeadForm(writer, turn.leadForm);
      const result = streamText({
        model: ref.model,
        system: turn.system,
        messages: modelMessages,
        maxOutputTokens: env.ai.maxOutputTokens,
        temperature: 0.2,
        timeout: env.ai.requestTimeoutMs,
        abortSignal: request.signal,
        maxRetries: 1,
        providerOptions: ref.providerOptions as never,
      });
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false }));
      try {
        const [text, usage] = await Promise.all([result.text, result.totalUsage]);
        const counts = {
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          cachedInputTokens: usage.inputTokenDetails?.cacheReadTokens ?? 0,
        };
        const price = await withRuntime((tx) => findPrice(tx, models.provider, ref.id));
        await persist({
          answer: text,
          status: "success",
          gap: detectGap(text, turn.knowledgeFound),
          usage: {
            purpose,
            provider: models.provider,
            modelId: ref.id,
            ...counts,
            reasoningTokens: usage.outputTokenDetails?.reasoningTokens ?? 0,
            estimatedCostUsd: estimateCostUsd(price, counts),
            pricingVersionId: price?.id ?? null,
          },
        });
      } catch (e) {
        await persist({
          answer: "",
          status: "error",
          gap: null,
          usage: {
            purpose,
            provider: models.provider,
            modelId: ref.id,
            inputTokens: 0,
            outputTokens: 0,
            cachedInputTokens: 0,
            reasoningTokens: 0,
            estimatedCostUsd: null,
            pricingVersionId: null,
          },
        });
        throw e;
      }
    },
    onError: (e) => {
      console.error(`[chat ${requestId}]`, e);
      return "Sorry, I couldn't answer that just now. Please try again, or use the Request a call back button and our team will contact you.";
    },
  });

  return createUIMessageStreamResponse({
    stream,
    headers: { "x-request-id": requestId, "Cache-Control": "no-store" },
  });
}
