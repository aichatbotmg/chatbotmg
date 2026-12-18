/**
 * Provider-neutral AI models. Application code receives Vercel AI SDK model objects from
 * `createAiModels()` and never imports a provider SDK directly, so the provider (Gemini now,
 * OpenAI/Anthropic later) and model ids are pure configuration.
 */
import type { EmbeddingModel, LanguageModel } from "ai";

export interface AiModels {
  provider: string;
  isMock: boolean;
  chat: { model: LanguageModel; id: string };
  /** Stronger model for complex (Level 3) requests; may be the same as `chat`. */
  complex: { model: LanguageModel; id: string };
  fallback: { model: LanguageModel; id: string } | undefined;
  embedding: {
    model: EmbeddingModel;
    id: string;
    dimensions: number;
    /** Provider-specific options for document vs query embeddings. */
    options: (purpose: "document" | "query") => Record<string, Record<string, unknown>> | undefined;
  };
}
