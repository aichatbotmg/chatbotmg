/**
 * The single place that turns configuration into AI models. Pure module (no `server-only`) so
 * CLI scripts such as the knowledge importer can use it; app code imports `./server.ts`.
 */
import { createGoogleGenerativeAI } from "@ai-sdk/google";

import type { AiProviderId, ServerEnv } from "@/lib/env/schema";

import { createMockChatModel, createMockEmbeddingModel } from "./mock";
import type { AiModels } from "./types";

export class AiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigurationError";
  }
}

function googleProvider(env: ServerEnv) {
  const apiKey = env.ai.apiKeys.google;
  if (!apiKey) throw new AiConfigurationError("GOOGLE_GENERATIVE_AI_API_KEY is not set.");
  return createGoogleGenerativeAI({ apiKey });
}

function languageModel(env: ServerEnv, provider: AiProviderId, modelId: string) {
  switch (provider) {
    case "google":
      return googleProvider(env)(modelId);
    default:
      // OpenAI and Anthropic adapters are added when those keys are used (same interface).
      throw new AiConfigurationError(`AI provider '${provider}' is not wired up yet.`);
  }
}

export function createAiModels(env: ServerEnv): AiModels {
  const dimensions = env.ai.embedding.dimensions;

  if (env.isMock) {
    return {
      provider: "mock",
      isMock: true,
      chat: { model: createMockChatModel("mock-chat-v1"), id: "mock-chat-v1" },
      complex: { model: createMockChatModel("mock-chat-complex-v1"), id: "mock-chat-complex-v1" },
      fallback: undefined,
      embedding: {
        model: createMockEmbeddingModel(dimensions),
        id: "mock-embedding-v1",
        dimensions,
        options: () => undefined,
      },
    };
  }

  const primary = env.ai.primaryProvider;
  const primaryModel = env.ai.primaryModel;
  if (!primary || !primaryModel)
    throw new AiConfigurationError("AI_PRIMARY_PROVIDER/AI_PRIMARY_MODEL missing.");
  const complexId = env.ai.complexModel ?? primaryModel;

  const embeddingProvider = env.ai.embedding.provider ?? primary;
  if (embeddingProvider !== "google") {
    throw new AiConfigurationError(
      `Embedding provider '${embeddingProvider}' is not wired up yet.`,
    );
  }
  const embeddingId = env.ai.embedding.model;

  return {
    provider: primary,
    isMock: false,
    chat: { model: languageModel(env, primary, primaryModel), id: primaryModel },
    complex: { model: languageModel(env, primary, complexId), id: complexId },
    fallback:
      env.ai.fallbackProvider && env.ai.fallbackModel
        ? {
            model: languageModel(env, env.ai.fallbackProvider, env.ai.fallbackModel),
            id: env.ai.fallbackModel,
          }
        : undefined,
    embedding: {
      model: googleProvider(env).embedding(embeddingId),
      id: embeddingId,
      dimensions,
      options: (purpose) => ({
        google: {
          outputDimensionality: dimensions,
          taskType: purpose === "document" ? "RETRIEVAL_DOCUMENT" : "RETRIEVAL_QUERY",
        },
      }),
    },
  };
}
