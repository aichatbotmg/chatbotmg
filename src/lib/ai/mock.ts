/**
 * MOCK AI PROVIDERS: development and automated tests only.
 *
 * These never call an external service and never produce company facts. Every chat
 * response is prefixed with MOCK_RESPONSE_PREFIX so mocked output cannot be mistaken for
 * real behaviour. The environment guard (src/lib/env/schema.ts) prevents mock mode in
 * staging and production.
 */
import type {
  ChatGenerationRequest,
  ChatGenerationResult,
  ChatProvider,
  EmbeddingProvider,
} from "./types";

export const MOCK_RESPONSE_PREFIX = "[MOCK RESPONSE]";

/** Rough, deterministic token estimate (about 4 characters per token). Mock only. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function lastUserMessage(request: ChatGenerationRequest): string {
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const m = request.messages[i];
    if (m?.role === "user") return m.content;
  }
  return "";
}

function buildMockText(request: ChatGenerationRequest): string {
  const question = lastUserMessage(request).slice(0, 200);
  return (
    `${MOCK_RESPONSE_PREFIX} This is a simulated reply from the development mock provider. ` +
    `No real AI model or company knowledge was used. You asked: "${question}"`
  );
}

export class MockChatProvider implements ChatProvider {
  readonly provider = "mock";
  readonly isMock = true;
  constructor(readonly model: string = "mock-chat-v1") {}

  async generate(request: ChatGenerationRequest): Promise<ChatGenerationResult> {
    const started = performance.now();
    request.signal?.throwIfAborted();
    const text = buildMockText(request);
    return this.result(request, text, started);
  }

  async *stream(
    request: ChatGenerationRequest,
  ): AsyncGenerator<string, ChatGenerationResult, void> {
    const started = performance.now();
    const text = buildMockText(request);
    for (const word of text.split(/(?<=\s)/)) {
      request.signal?.throwIfAborted();
      yield word;
    }
    return this.result(request, text, started);
  }

  private result(
    request: ChatGenerationRequest,
    text: string,
    started: number,
  ): ChatGenerationResult {
    const input = [
      request.system,
      request.context ?? "",
      ...request.messages.map((m) => m.content),
    ].join("\n");
    return {
      text,
      provider: this.provider,
      model: this.model,
      usage: { inputTokens: estimateTokens(input), outputTokens: estimateTokens(text) },
      latencyMs: performance.now() - started,
      isMock: true,
    };
  }
}

/** 32-bit FNV-1a hash. */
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

/**
 * Deterministic "hashed bag of words" embeddings. Texts that share words get similar vectors,
 * which is enough to exercise the retrieval pipeline locally. It has no semantic or
 * multilingual understanding and must never be used to judge retrieval quality.
 */
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly provider = "mock";
  readonly isMock = true;
  readonly model: string;
  constructor(
    readonly dimensions: number = 1536,
    model = "mock-embedding-v1",
  ) {
    this.model = model;
  }

  async embed(texts: readonly string[], signal?: AbortSignal): Promise<number[][]> {
    return texts.map((text) => {
      signal?.throwIfAborted();
      const vector = new Array<number>(this.dimensions).fill(0);
      for (const token of mockTokenize(text)) {
        const index = fnv1a(token) % this.dimensions;
        const sign = fnv1a(token, 0x9e3779b9) % 2 === 0 ? 1 : -1;
        vector[index] = (vector[index] ?? 0) + sign;
      }
      const norm = Math.hypot(...vector);
      return norm === 0 ? vector : vector.map((v) => v / norm);
    });
  }
}
