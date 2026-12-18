import "server-only";

import type { ServerEnv } from "@/lib/env/schema";

import { MockChatProvider, MockEmbeddingProvider } from "./mock";
import type { AiProviders } from "./types";

export class NotImplementedYetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotImplementedYetError";
  }
}

/**
 * Single factory for AI providers. Everything else obtains providers from here.
 * Live providers are intentionally not implemented in Phase 1; they arrive in Phase 4
 * (Vercel AI SDK) and will be selected from `ai_model_configs` plus environment defaults.
 */
export function createAiProviders(env: ServerEnv): AiProviders {
  if (env.isMock) {
    const chat = new MockChatProvider("mock-chat-v1");
    return {
      chat,
      complexChat: new MockChatProvider("mock-chat-complex-v1"),
      fallbackChat: undefined,
      embeddings: new MockEmbeddingProvider(env.ai.embedding.dimensions, env.ai.embedding.model),
    };
  }
  throw new NotImplementedYetError(
    "Live AI providers are not implemented yet (planned for Phase 4). Use APP_MODE=mock locally.",
  );
}
