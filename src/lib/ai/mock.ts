/**
 * MOCK AI MODELS: offline development and automated tests only.
 *
 * Built on the AI SDK's official test doubles so mock and real providers share the exact same
 * code path. Chat output is prefixed with MOCK_RESPONSE_PREFIX and only echoes retrieved
 * context; it never invents facts. Embeddings are deterministic hashed bag-of-words vectors:
 * useful for exercising the pipeline, useless for judging retrieval quality.
 */
import { simulateReadableStream } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4 } from "ai/test";

export const MOCK_RESPONSE_PREFIX = "[MOCK RESPONSE]";

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function fnv1a(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/** Lower-case, Unicode-normalised word tokens (Devanagari and Latin). */
export function mockTokenize(text: string): string[] {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 0);
}

export function mockEmbed(text: string, dimensions: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  for (const token of mockTokenize(text)) {
    const index = fnv1a(token) % dimensions;
    const sign = fnv1a(token, 0x9e3779b9) % 2 === 0 ? 1 : -1;
    vector[index] = (vector[index] ?? 0) + sign;
  }
  const norm = Math.hypot(...vector);
  return norm === 0 ? vector : vector.map((v) => v / norm);
}

type PromptMessage = { role: string; content: unknown };

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((p) =>
        p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text) : "",
      )
      .join(" ");
  }
  return "";
}

/** Deterministic reply built only from the prompt: last question + start of the knowledge block. */
export function buildMockReply(prompt: readonly PromptMessage[]): string {
  const system = prompt
    .filter((m) => m.role === "system")
    .map((m) => textOf(m.content))
    .join("\n");
  const lastUser = [...prompt].reverse().find((m) => m.role === "user");
  const question = textOf(lastUser?.content).slice(0, 200);
  // The knowledge block is the last <knowledge>…</knowledge> section (rules mention the tag too).
  const start = system.lastIndexOf("<knowledge>\n");
  const end = system.lastIndexOf("</knowledge>");
  const knowledge = start >= 0 && end > start ? system.slice(start + 12, end).trim() : "";
  const firstFacts = knowledge.split("\n").filter(Boolean).slice(0, 6).join("\n");
  return (
    `${MOCK_RESPONSE_PREFIX} Simulated reply; no real AI model was used.\n\n` +
    `Question: "${question}"\n\n` +
    (firstFacts ? `Retrieved knowledge (excerpt):\n${firstFacts}` : "No knowledge was retrieved.")
  );
}

function usageFor(input: string, output: string) {
  return {
    inputTokens: {
      total: estimateTokens(input),
      noCache: estimateTokens(input),
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: estimateTokens(output),
      text: estimateTokens(output),
      reasoning: undefined,
    },
  };
}

export function createMockChatModel(modelId = "mock-chat-v1") {
  return new MockLanguageModelV4({
    provider: "mock",
    modelId,
    doGenerate: async (options) => {
      const prompt = options.prompt as unknown as PromptMessage[];
      const text = buildMockReply(prompt);
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: undefined },
        usage: usageFor(JSON.stringify(prompt), text),
        warnings: [],
      };
    },
    doStream: async (options) => {
      const prompt = options.prompt as unknown as PromptMessage[];
      const text = buildMockReply(prompt);
      const words = text.split(/(?<=\s)/);
      return {
        stream: simulateReadableStream({
          initialDelayInMs: 0,
          chunkDelayInMs: 5,
          chunks: [
            { type: "text-start" as const, id: "t1" },
            ...words.map((delta) => ({ type: "text-delta" as const, id: "t1", delta })),
            { type: "text-end" as const, id: "t1" },
            {
              type: "finish" as const,
              finishReason: { unified: "stop" as const, raw: undefined },
              logprobs: undefined,
              usage: usageFor(JSON.stringify(prompt), text),
            },
          ],
        }),
      };
    },
  });
}

export function createMockEmbeddingModel(dimensions: number, modelId = "mock-embedding-v1") {
  return new MockEmbeddingModelV4({
    provider: "mock",
    modelId,
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((v) => mockEmbed(String(v), dimensions)),
      usage: { tokens: values.reduce((n, v) => n + estimateTokens(String(v)), 0) },
      warnings: [],
    }),
  });
}
