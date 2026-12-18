/**
 * Provider-neutral AI interfaces.
 *
 * Application code depends on these interfaces only. Real implementations (Vercel AI SDK
 * with OpenAI / Gemini / Anthropic) are added in Phase 4 behind the same contracts, so the
 * mock providers can be swapped out without touching retrieval, routing or UI code.
 */

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatGenerationRequest {
  /** Versioned system instructions (never contain secrets; never rely on their secrecy). */
  system: string;
  /** Compact conversation context, already trimmed to the configured limits. */
  messages: readonly ChatMessage[];
  /** Retrieved, approved knowledge passed as untrusted data, not instructions. */
  context?: string;
  maxOutputTokens: number;
  signal?: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  reasoningTokens?: number;
}

export interface ChatGenerationResult {
  text: string;
  provider: string;
  model: string;
  usage: TokenUsage;
  latencyMs: number;
  isMock: boolean;
}

export interface ChatProvider {
  readonly provider: string;
  readonly model: string;
  readonly isMock: boolean;
  generate(request: ChatGenerationRequest): Promise<ChatGenerationResult>;
  /** Yields text deltas; the generator's return value is the final result. */
  stream(request: ChatGenerationRequest): AsyncGenerator<string, ChatGenerationResult, void>;
}

export interface EmbeddingProvider {
  readonly provider: string;
  readonly model: string;
  readonly dimensions: number;
  readonly isMock: boolean;
  embed(texts: readonly string[], signal?: AbortSignal): Promise<number[][]>;
}

export interface AiProviders {
  chat: ChatProvider;
  /** Stronger model for Level 3 (complex) requests; may be the same as `chat`. */
  complexChat: ChatProvider;
  fallbackChat: ChatProvider | undefined;
  embeddings: EmbeddingProvider;
}
