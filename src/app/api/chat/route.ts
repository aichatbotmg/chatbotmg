import { randomUUID } from "node:crypto";

import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import { z } from "zod";

import { prepareTurn } from "@/features/chat/engine";
import { findSession, MAX_MESSAGES_PER_SESSION, recordTurn } from "@/features/chat/sessions";
import { detectLanguage } from "@/features/knowledge/normalize";
import { findWebsiteConfig } from "@/features/websites/registry";
import { siteKeySchema } from "@/features/websites/schema";
import { getAiModels } from "@/lib/ai/server";
import { isDatabaseConfigured, withRuntime } from "@/lib/db/runtime";
import { getServerEnv } from "@/lib/env/server";
import { checkRateLimit, clientIp } from "@/lib/security/rate-limit";

const MAX_HISTORY = 10;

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
  const ipLimit = checkRateLimit(`chat-ip:${clientIp(request)}`, 30, 60_000);
  const tokenLimit = checkRateLimit(`chat-session:${token}`, 12, 60_000);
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
  const userMessages = messages
    .filter((m) => m.role === "user")
    .map(textOf)
    .slice(-6);
  const turn = await withRuntime((tx) =>
    prepareTurn(tx, models, {
      userMessages,
      assistantName: site.displayName,
      siteDefaultProjectSlug: site.defaultProjectSlug,
      siteName: site.name,
      retrievalLimit: env.chat.retrievalMaxChunks,
      includesPreliminary: env.allowPreliminaryKnowledge,
    }),
  );
  const language = detectLanguage(question);

  const persist = (
    answer: string,
    extra: {
      inputTokens: number;
      outputTokens: number;
      status: "success" | "error" | "timeout";
      modelId: string;
      provider: string;
    },
  ) =>
    withRuntime((tx) =>
      recordTurn(tx, {
        session,
        question,
        answer,
        language,
        intent: turn.kind === "direct" ? turn.intent : "knowledge_query",
        routeLevel: turn.routeLevel,
        latencyMs: performance.now() - started,
        requestId,
        ...extra,
      }),
    ).catch((e: unknown) => console.error(`[chat ${requestId}] failed to record turn`, e));

  const stream = createUIMessageStream({
    async execute({ writer }) {
      if (turn.kind === "direct") {
        writer.write({ type: "start" });
        writer.write({ type: "text-start", id: "direct" });
        writer.write({ type: "text-delta", id: "direct", delta: turn.text });
        writer.write({ type: "text-end", id: "direct" });
        writer.write({ type: "finish" });
        await persist(turn.text, {
          inputTokens: 0,
          outputTokens: 0,
          status: "success",
          modelId: "level0",
          provider: "none",
        });
        return;
      }

      const model = turn.routeLevel === 3 ? models.complex : models.chat;
      const history = messages.slice(-MAX_HISTORY);
      const result = streamText({
        model: model.model,
        system: turn.system,
        messages: await convertToModelMessages(history),
        maxOutputTokens: env.ai.maxOutputTokens,
        temperature: 0.2,
        timeout: env.ai.requestTimeoutMs,
        abortSignal: request.signal,
        maxRetries: 1,
      });
      writer.merge(toUIMessageStream({ stream: result.stream }));
      try {
        const [text, usage] = await Promise.all([result.text, result.totalUsage]);
        await persist(text, {
          inputTokens: usage.inputTokens ?? 0,
          outputTokens: usage.outputTokens ?? 0,
          status: "success",
          modelId: model.id,
          provider: models.provider,
        });
      } catch (e) {
        await persist("", {
          inputTokens: 0,
          outputTokens: 0,
          status: "error",
          modelId: model.id,
          provider: models.provider,
        });
        throw e;
      }
    },
    onError: (e) => {
      console.error(`[chat ${requestId}]`, e);
      return "Sorry, I couldn't answer that just now. Please try again, or contact our team at the number on the website.";
    },
  });

  return createUIMessageStreamResponse({
    stream,
    headers: { "x-request-id": requestId, "Cache-Control": "no-store" },
  });
}
