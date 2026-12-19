/**
 * Provider-neutral AI models. Application code receives Vercel AI SDK model objects from
 * `createAiModels()` and never imports a provider SDK directly, so the provider (Gemini now,
 * OpenAI/Anthropic later) and model ids are pure configuration.
 */
import type { EmbeddingModel, LanguageModel } from "ai";

/** Provider options passed with every call of a model (e.g. Gemini thinking settings). */
export type CallProviderOptions = Record<string, Record<string, unknown>>;

export interface ChatModelRef {
  model: LanguageModel;
  id: string;
  providerOptions?: CallProviderOptions;
}

export interface AiModels {
  provider: string;
  isMock: boolean;
  chat: ChatModelRef;
  /** Stronger model for complex (Level 3) requests; may be the same as `chat`. */
  complex: ChatModelRef;
  fallback: ChatModelRef | undefined;
  embedding: {
    model: EmbeddingModel;
    id: string;
    dimensions: number;
    /** Provider-specific options for document vs query embeddings. */
    options: (purpose: "document" | "query") => Record<string, Record<string, unknown>> | undefined;
  };
}
