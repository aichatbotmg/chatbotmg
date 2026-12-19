/**
 * Server environment validation.
 *
 * This module is pure (no `server-only` import) so it can be unit tested and reused by
 * `next.config.ts` at build time. Application code must read configuration through
 * `getServerEnv()` in `./server.ts`, never through `process.env` directly.
 *
 * Safety rules enforced here (see docs/decisions/0004-mock-mode-guard.md):
 *  1. Mock mode is only allowed when APP_ENV is `development` or `test`.
 *  2. Any production Node build/start (NODE_ENV=production) must set APP_ENV explicitly.
 *  3. A production Node process in mock mode additionally requires
 *     ALLOW_MOCK_IN_PRODUCTION_BUILD=true (used only for local e2e runs of `next start`).
 *  4. On Vercel, VERCEL_ENV=production must match APP_ENV=production.
 *  5. Live mode requires every credential its configured providers need.
 *  6. APP_ENV=production requires distributed rate limiting and spending limits.
 *
 * Error messages list variable NAMES only. Values are never echoed.
 */
import { z } from "zod";

export const APP_ENVS = ["development", "test", "staging", "production"] as const;
export const APP_MODES = ["mock", "live"] as const;
export const AI_PROVIDERS = ["openai", "google", "anthropic"] as const;

export type AppEnv = (typeof APP_ENVS)[number];
export type AppMode = (typeof APP_MODES)[number];
export type AiProviderId = (typeof AI_PROVIDERS)[number];

const PROVIDER_KEY_VAR: Record<AiProviderId, string> = {
  openai: "OPENAI_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
};

const optionalString = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

const optionalUrl = optionalString.pipe(z.url().optional());

const intWithDefault = (def: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(def);

const numberOptional = optionalString
  .transform((v) => (v === undefined ? undefined : Number(v)))
  .pipe(z.number().positive().optional());

const booleanFlag = optionalString.transform((v) => v === "true");

const rawSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  VERCEL_ENV: optionalString,
  APP_ENV: optionalString.pipe(z.enum(APP_ENVS).optional()),
  APP_MODE: optionalString.pipe(z.enum(APP_MODES).optional()),
  ALLOW_MOCK_IN_PRODUCTION_BUILD: booleanFlag,
  KNOWLEDGE_ALLOW_PRELIMINARY: booleanFlag,

  NEXT_PUBLIC_APP_URL: optionalUrl,

  // Supabase
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalString,
  SUPABASE_SECRET_KEY: optionalString,
  DATABASE_URL_CHATBOT_RUNTIME: optionalString,
  DATABASE_URL_ADMIN: optionalString,

  // Public chat session signing
  SESSION_SIGNING_SECRET: optionalString,

  // AI providers
  AI_PRIMARY_PROVIDER: optionalString.pipe(z.enum(AI_PROVIDERS).optional()),
  AI_PRIMARY_MODEL: optionalString,
  AI_COMPLEX_MODEL: optionalString,
  // Reasoning effort for Gemini 2.5+/3 models. "minimal"/"off" keeps answers fast and cheap.
  AI_THINKING_LEVEL: optionalString.pipe(z.enum(THINKING_LEVELS).optional()),
  AI_COMPLEX_THINKING_LEVEL: optionalString.pipe(z.enum(THINKING_LEVELS).optional()),
  AI_FALLBACK_PROVIDER: optionalString.pipe(z.enum(AI_PROVIDERS).optional()),
  AI_FALLBACK_MODEL: optionalString,
  OPENAI_API_KEY: optionalString,
  GOOGLE_GENERATIVE_AI_API_KEY: optionalString,
  ANTHROPIC_API_KEY: optionalString,

  EMBEDDING_PROVIDER: optionalString.pipe(z.enum(AI_PROVIDERS).optional()),
  EMBEDDING_MODEL: optionalString,
  EMBEDDING_DIMENSIONS: intWithDefault(1536, 64, 4096),

  // Limits
  AI_MAX_OUTPUT_TOKENS: intWithDefault(600, 50, 8000),
  AI_MAX_CONTEXT_TOKENS: intWithDefault(6000, 500, 200_000),
  AI_REQUEST_TIMEOUT_MS: intWithDefault(20_000, 1000, 120_000),
  AI_DAILY_SPEND_LIMIT_USD: numberOptional,
  AI_MONTHLY_SPEND_LIMIT_USD: numberOptional,
  CHAT_MAX_MESSAGE_CHARS: intWithDefault(1000, 50, 8000),
  RETRIEVAL_MAX_CHUNKS: intWithDefault(6, 1, 20),

  // Optional services
  UPSTASH_REDIS_REST_URL: optionalUrl,
  UPSTASH_REDIS_REST_TOKEN: optionalString,
  // Names set by the Upstash integration in the Vercel Marketplace (used if the above are unset).
  KV_REST_API_URL: optionalUrl,
  KV_REST_API_TOKEN: optionalString,
  SENTRY_DSN: optionalUrl,
  LANGFUSE_PUBLIC_KEY: optionalString,
  LANGFUSE_SECRET_KEY: optionalString,
  LANGFUSE_BASE_URL: optionalUrl,
  TURNSTILE_SECRET_KEY: optionalString,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: optionalString,
});

type RawEnv = z.infer<typeof rawSchema>;

export interface ServerEnv {
  appEnv: AppEnv;
  appMode: AppMode;
  isMock: boolean;
  /** Website-derived preliminary knowledge may be served (development/test only). */
  allowPreliminaryKnowledge: boolean;
  nodeEnv: RawEnv["NODE_ENV"];
  appUrl: string | undefined;
  supabase: {
    url: string | undefined;
    publishableKey: string | undefined;
    secretKey: string | undefined;
    chatbotRuntimeDatabaseUrl: string | undefined;
    /**
     * Owner connection: CLI scripts (importer, migrations) and the admin panel server, which
     * always switches to the signed-in user's `authenticated` role first (ADR 0010).
     * Never used by the public chat API.
     */
    adminDatabaseUrl: string | undefined;
  };
  sessionSigningSecret: string | undefined;
  ai: {
    primaryProvider: AiProviderId | undefined;
    primaryModel: string | undefined;
    complexModel: string | undefined;
    fallbackProvider: AiProviderId | undefined;
    fallbackModel: string | undefined;
    apiKeys: Partial<Record<AiProviderId, string>>;
    embedding: { provider: AiProviderId | undefined; model: string; dimensions: number };
    maxOutputTokens: number;
    /** Reasoning effort per purpose (provider-neutral; mapped per model in lib/ai/factory.ts). */
    thinking: { chat: ThinkingLevel; complex: ThinkingLevel };
    maxContextTokens: number;
    requestTimeoutMs: number;
    dailySpendLimitUsd: number | undefined;
    monthlySpendLimitUsd: number | undefined;
  };
  chat: { maxMessageChars: number; retrievalMaxChunks: number };
  services: {
    upstash: { url: string; token: string } | undefined;
    sentryDsn: string | undefined;
    langfuse: { publicKey: string; secretKey: string; baseUrl: string | undefined } | undefined;
    turnstile: { secretKey: string; siteKey: string } | undefined;
  };
}

export class EnvValidationError extends Error {
  readonly problems: readonly string[];
  constructor(problems: readonly string[]) {
    super(
      `Invalid server environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}\n` +
        "See .env.example and docs/deployment/environment-variables.md.",
    );
    this.name = "EnvValidationError";
    this.problems = problems;
  }
}

/** Parse and validate a raw environment object. Throws EnvValidationError on any problem. */
export function parseServerEnv(input: Record<string, string | undefined>): ServerEnv {
  const parsed = rawSchema.safeParse(input);
  if (!parsed.success) {
    // Report variable names and the kind of problem only, never the offending value.
    const problems = parsed.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.code}`,
    );
    throw new EnvValidationError(problems);
  }
  const raw = parsed.data;
  const problems: string[] = [];

  // --- APP_ENV ---------------------------------------------------------------
  let appEnv: AppEnv;
  if (raw.APP_ENV) {
    appEnv = raw.APP_ENV;
  } else if (raw.NODE_ENV === "production") {
    problems.push(
      "APP_ENV must be set explicitly for production Node builds (NODE_ENV=production).",
    );
    appEnv = "production"; // assume the strictest environment while collecting problems
  } else {
    appEnv = raw.NODE_ENV === "test" ? "test" : "development";
  }

  if (raw.VERCEL_ENV === "production" && appEnv !== "production") {
    problems.push("VERCEL_ENV is 'production' but APP_ENV is not 'production'.");
  }

  // --- APP_MODE --------------------------------------------------------------
  const devLike = appEnv === "development" || appEnv === "test";
  let appMode: AppMode;
  if (raw.APP_MODE) {
    appMode = raw.APP_MODE;
  } else if (devLike) {
    appMode = "mock";
  } else {
    problems.push(`APP_MODE must be set explicitly when APP_ENV is '${appEnv}'.`);
    appMode = "live";
  }

  if (appMode === "mock") {
    if (!devLike) {
      problems.push(`Mock mode is forbidden when APP_ENV is '${appEnv}'. Set APP_MODE=live.`);
    }
    if (raw.VERCEL_ENV === "production") {
      problems.push("Mock mode is forbidden on a Vercel production deployment.");
    }
    if (raw.NODE_ENV === "production" && !raw.ALLOW_MOCK_IN_PRODUCTION_BUILD) {
      problems.push(
        "Mock mode in a production Node build requires ALLOW_MOCK_IN_PRODUCTION_BUILD=true " +
          "(local end-to-end testing only).",
      );
    }
  }

  if (raw.ALLOW_MOCK_IN_PRODUCTION_BUILD && !devLike) {
    problems.push(`ALLOW_MOCK_IN_PRODUCTION_BUILD must not be set when APP_ENV is '${appEnv}'.`);
  }

  if (raw.KNOWLEDGE_ALLOW_PRELIMINARY && !devLike) {
    problems.push(
      `KNOWLEDGE_ALLOW_PRELIMINARY must not be set when APP_ENV is '${appEnv}'; ` +
        "only management-approved knowledge may be served outside development/test.",
    );
  }

  // --- Live-mode requirements --------------------------------------------------
  const apiKeys: Partial<Record<AiProviderId, string>> = {};
  if (raw.OPENAI_API_KEY) apiKeys.openai = raw.OPENAI_API_KEY;
  if (raw.GOOGLE_GENERATIVE_AI_API_KEY) apiKeys.google = raw.GOOGLE_GENERATIVE_AI_API_KEY;
  if (raw.ANTHROPIC_API_KEY) apiKeys.anthropic = raw.ANTHROPIC_API_KEY;

  const requireVar = (name: keyof RawEnv, reason: string) => {
    if (raw[name] === undefined) problems.push(`${name} is required ${reason}.`);
  };

  if (appMode === "live") {
    const why = "in live mode";
    requireVar("NEXT_PUBLIC_APP_URL", why);
    requireVar("NEXT_PUBLIC_SUPABASE_URL", why);
    requireVar("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", why);
    requireVar("SUPABASE_SECRET_KEY", why);
    requireVar("DATABASE_URL_CHATBOT_RUNTIME", why);
    requireVar("SESSION_SIGNING_SECRET", why);
    requireVar("AI_PRIMARY_PROVIDER", why);
    requireVar("AI_PRIMARY_MODEL", why);
    requireVar("EMBEDDING_MODEL", why);

    for (const provider of [
      raw.AI_PRIMARY_PROVIDER,
      raw.AI_FALLBACK_PROVIDER,
      raw.EMBEDDING_PROVIDER,
    ]) {
      if (provider && !apiKeys[provider]) {
        problems.push(
          `${PROVIDER_KEY_VAR[provider]} is required because '${provider}' is configured.`,
        );
      }
    }
    if (raw.AI_FALLBACK_PROVIDER && !raw.AI_FALLBACK_MODEL) {
      problems.push("AI_FALLBACK_MODEL is required when AI_FALLBACK_PROVIDER is set.");
    }
  }

  if (raw.SESSION_SIGNING_SECRET !== undefined && raw.SESSION_SIGNING_SECRET.length < 32) {
    problems.push("SESSION_SIGNING_SECRET must be at least 32 characters.");
  }

  // --- Public-launch requirements ----------------------------------------------
  if (appEnv === "production") {
    const why = "when APP_ENV=production (public launch requirement)";
    if (!(raw.UPSTASH_REDIS_REST_URL ?? raw.KV_REST_API_URL))
      problems.push(`UPSTASH_REDIS_REST_URL (or KV_REST_API_URL) is required ${why}.`);
    if (!(raw.UPSTASH_REDIS_REST_TOKEN ?? raw.KV_REST_API_TOKEN))
      problems.push(`UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_TOKEN) is required ${why}.`);
    requireVar("AI_DAILY_SPEND_LIMIT_USD", why);
    requireVar("AI_MONTHLY_SPEND_LIMIT_USD", why);
  }

  const pairs: Array<[keyof RawEnv, keyof RawEnv]> = [
    ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    ["LANGFUSE_PUBLIC_KEY", "LANGFUSE_SECRET_KEY"],
    ["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"],
  ];
  for (const [a, b] of pairs) {
    if ((raw[a] === undefined) !== (raw[b] === undefined)) {
      problems.push(`${a} and ${b} must be set together.`);
    }
  }

  if (problems.length > 0) throw new EnvValidationError(problems);

  return {
    appEnv,
    appMode,
    isMock: appMode === "mock",
    allowPreliminaryKnowledge: raw.KNOWLEDGE_ALLOW_PRELIMINARY,
    nodeEnv: raw.NODE_ENV,
    appUrl: raw.NEXT_PUBLIC_APP_URL,
    supabase: {
      url: raw.NEXT_PUBLIC_SUPABASE_URL,
      publishableKey: raw.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      secretKey: raw.SUPABASE_SECRET_KEY,
      chatbotRuntimeDatabaseUrl: raw.DATABASE_URL_CHATBOT_RUNTIME,
      adminDatabaseUrl: raw.DATABASE_URL_ADMIN,
    },
    sessionSigningSecret: raw.SESSION_SIGNING_SECRET,
    ai: {
      primaryProvider: raw.AI_PRIMARY_PROVIDER,
      primaryModel: raw.AI_PRIMARY_MODEL,
      complexModel: raw.AI_COMPLEX_MODEL,
      fallbackProvider: raw.AI_FALLBACK_PROVIDER,
      fallbackModel: raw.AI_FALLBACK_MODEL,
      apiKeys,
      embedding: {
        provider: raw.EMBEDDING_PROVIDER,
        model: raw.EMBEDDING_MODEL ?? (appMode === "mock" ? "mock-embedding-v1" : ""),
        dimensions: raw.EMBEDDING_DIMENSIONS,
      },
      maxOutputTokens: raw.AI_MAX_OUTPUT_TOKENS,
      thinking: {
        chat: raw.AI_THINKING_LEVEL ?? "minimal",
        complex: raw.AI_COMPLEX_THINKING_LEVEL ?? "low",
      },
      maxContextTokens: raw.AI_MAX_CONTEXT_TOKENS,
      requestTimeoutMs: raw.AI_REQUEST_TIMEOUT_MS,
      dailySpendLimitUsd: raw.AI_DAILY_SPEND_LIMIT_USD,
      monthlySpendLimitUsd: raw.AI_MONTHLY_SPEND_LIMIT_USD,
    },
    chat: {
      maxMessageChars: raw.CHAT_MAX_MESSAGE_CHARS,
      retrievalMaxChunks: raw.RETRIEVAL_MAX_CHUNKS,
    },
    services: {
      upstash:
        (raw.UPSTASH_REDIS_REST_URL ?? raw.KV_REST_API_URL) &&
        (raw.UPSTASH_REDIS_REST_TOKEN ?? raw.KV_REST_API_TOKEN)
          ? {
              url: (raw.UPSTASH_REDIS_REST_URL ?? raw.KV_REST_API_URL)!,
              token: (raw.UPSTASH_REDIS_REST_TOKEN ?? raw.KV_REST_API_TOKEN)!,
            }
          : undefined,
      sentryDsn: raw.SENTRY_DSN,
      langfuse:
        raw.LANGFUSE_PUBLIC_KEY && raw.LANGFUSE_SECRET_KEY
          ? {
              publicKey: raw.LANGFUSE_PUBLIC_KEY,
              secretKey: raw.LANGFUSE_SECRET_KEY,
              baseUrl: raw.LANGFUSE_BASE_URL,
            }
          : undefined,
      turnstile:
        raw.TURNSTILE_SECRET_KEY && raw.NEXT_PUBLIC_TURNSTILE_SITE_KEY
          ? { secretKey: raw.TURNSTILE_SECRET_KEY, siteKey: raw.NEXT_PUBLIC_TURNSTILE_SITE_KEY }
          : undefined,
    },
  };
}

/** Non-secret summary that is safe to expose in health checks and logs. */
export function publicEnvSummary(env: ServerEnv) {
  return {
    appEnv: env.appEnv,
    mode: env.appMode,
    database: env.supabase.chatbotRuntimeDatabaseUrl ? "configured" : "not-configured",
    knowledge: env.allowPreliminaryKnowledge ? "approved+preliminary" : "approved-only",
    optionalServices: {
      distributedRateLimiting: env.services.upstash !== undefined,
      errorMonitoring: env.services.sentryDsn !== undefined,
      aiObservability: env.services.langfuse !== undefined,
      botProtection: env.services.turnstile !== undefined,
    },
  } as const;
}
