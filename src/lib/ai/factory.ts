/**
 * The single place that turns configuration into AI models. Pure module (no `server-only`) so
 * CLI scripts such as the knowledge importer can use it; app code imports `./server.ts`.
 */
import { createGoogleGenerativeAI } from "@ai-sdk/google";

import type { AiProviderId, ServerEnv, ThinkingLevel } from "@/lib/env/schema";

import { createMockChatModel, createMockEmbeddingModel } from "./mock";
import type { AiModels, CallProviderOptions } from "./types";

/**
 * Gemini reasoning ("thinking") settings for a model. Thinking tokens are billed as output and
 * delay the first word, so chat uses the lowest level the model supports.
 * - Gemini 2.5: a token budget (0 turns it off where allowed; Pro needs at least 128).
 * - Gemini 3+: a thinking level; only Flash-Lite and 3.5 Flash support "minimal".
 * - Older models: no thinking settings.
 */
export function googleThinkingOptions(
  modelId: string,
  level: ThinkingLevel,
): CallProviderOptions | undefined {
  const id = modelId.toLowerCase();
  if (/^gemini-(1|2\.0)/.test(id)) return undefined;
  if (id.startsWith("gemini-2.5")) {
    const isPro = id.includes("pro");
    const budgets: Record<ThinkingLevel, number> = {
      off: isPro ? 128 : 0,
      minimal: isPro ? 128 : 0,
      low: 512,
      medium: 2048,
      high: 8192,
    };
    return {
      google: { thinkingConfig: { thinkingBudget: budgets[level], includeThoughts: false } },
    };
  }
  const supportsMinimal = /lite|gemini-3\.5-flash$|nano/.test(id);
  const wanted = level === "off" ? "minimal" : level;
  const thinkingLevel = wanted === "minimal" && !supportsMinimal ? "low" : wanted;
  return { google: { thinkingConfig: { thinkingLevel, includeThoughts: false } } };
}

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

function thinkingFor(
  provider: AiProviderId,
  modelId: string,
  level: ThinkingLevel,
): CallProviderOptions | undefined {
  return provider === "google" ? googleThinkingOptions(modelId, level) : undefined;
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
    chat: {
      model: languageModel(env, primary, primaryModel),
      id: primaryModel,
      providerOptions: thinkingFor(primary, primaryModel, env.ai.thinking.chat),
    },
    complex: {
      model: languageModel(env, primary, complexId),
      id: complexId,
      providerOptions: thinkingFor(primary, complexId, env.ai.thinking.complex),
    },
    fallback:
      env.ai.fallbackProvider && env.ai.fallbackModel
        ? {
            model: languageModel(env, env.ai.fallbackProvider, env.ai.fallbackModel),
            id: env.ai.fallbackModel,
            providerOptions: thinkingFor(
              env.ai.fallbackProvider,
              env.ai.fallbackModel,
              env.ai.thinking.chat,
            ),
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
