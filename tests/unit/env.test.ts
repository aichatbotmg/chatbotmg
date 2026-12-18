import { describe, expect, it } from "vitest";

import { EnvValidationError, parseServerEnv, publicEnvSummary } from "@/lib/env/schema";

const SECRET = "sk-test-THIS-VALUE-MUST-NEVER-APPEAR-IN-ERRORS";

const liveBase = {
  NEXT_PUBLIC_APP_URL: "https://chat.example.com",
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SECRET_KEY: "sb_secret_x",
  DATABASE_URL_CHATBOT_RUNTIME: "postgres://chatbot_runtime@db/postgres",
  SESSION_SIGNING_SECRET: "x".repeat(40),
  AI_PRIMARY_PROVIDER: "openai",
  AI_PRIMARY_MODEL: "some-model",
  EMBEDDING_PROVIDER: "openai",
  EMBEDDING_MODEL: "text-embedding-3-small",
  OPENAI_API_KEY: SECRET,
};

const productionExtras = {
  UPSTASH_REDIS_REST_URL: "https://redis.example.com",
  UPSTASH_REDIS_REST_TOKEN: "token",
  AI_DAILY_SPEND_LIMIT_USD: "5",
  AI_MONTHLY_SPEND_LIMIT_USD: "100",
};

function problemsOf(input: Record<string, string | undefined>): string[] {
  try {
    parseServerEnv(input);
    return [];
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    return [...(error as EnvValidationError).problems];
  }
}

describe("parseServerEnv", () => {
  it("defaults to mock mode in local development with no configuration", () => {
    const env = parseServerEnv({ NODE_ENV: "development" });
    expect(env.appEnv).toBe("development");
    expect(env.appMode).toBe("mock");
    expect(env.isMock).toBe(true);
    expect(env.ai.embedding.dimensions).toBe(1536);
  });

  it("refuses mock mode for APP_ENV=production", () => {
    const problems = problemsOf({
      NODE_ENV: "production",
      APP_ENV: "production",
      APP_MODE: "mock",
    });
    expect(problems.some((p) => p.includes("Mock mode is forbidden"))).toBe(true);
  });

  it("refuses mock mode for staging", () => {
    expect(problemsOf({ APP_ENV: "staging", APP_MODE: "mock" }).join()).toContain("forbidden");
  });

  it("requires APP_ENV for any production Node build", () => {
    expect(problemsOf({ NODE_ENV: "production" }).join()).toContain("APP_ENV must be set");
  });

  it("refuses mock mode in a production build unless explicitly allowed for local e2e", () => {
    const blocked = problemsOf({
      NODE_ENV: "production",
      APP_ENV: "development",
      APP_MODE: "mock",
    });
    expect(blocked.join()).toContain("ALLOW_MOCK_IN_PRODUCTION_BUILD");
    const allowed = parseServerEnv({
      NODE_ENV: "production",
      APP_ENV: "development",
      APP_MODE: "mock",
      ALLOW_MOCK_IN_PRODUCTION_BUILD: "true",
    });
    expect(allowed.isMock).toBe(true);
  });

  it("refuses mock mode on a Vercel production deployment even with the override flag", () => {
    const problems = problemsOf({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      APP_ENV: "development",
      APP_MODE: "mock",
      ALLOW_MOCK_IN_PRODUCTION_BUILD: "true",
    });
    expect(problems.length).toBeGreaterThanOrEqual(2);
  });

  it("lists every missing live-mode variable by name", () => {
    const problems = problemsOf({ APP_ENV: "development", APP_MODE: "live" });
    for (const name of [
      "NEXT_PUBLIC_SUPABASE_URL",
      "SUPABASE_SECRET_KEY",
      "SESSION_SIGNING_SECRET",
      "AI_PRIMARY_MODEL",
    ]) {
      expect(problems.join("\n")).toContain(name);
    }
  });

  it("requires the API key of each configured provider", () => {
    const problems = problemsOf({
      ...liveBase,
      APP_ENV: "development",
      APP_MODE: "live",
      AI_FALLBACK_PROVIDER: "anthropic",
      AI_FALLBACK_MODEL: "m",
    });
    expect(problems.join()).toContain("ANTHROPIC_API_KEY");
  });

  it("requires rate limiting and spend limits for production", () => {
    const problems = problemsOf({
      ...liveBase,
      NODE_ENV: "production",
      APP_ENV: "production",
      APP_MODE: "live",
    });
    expect(problems.join("\n")).toContain("UPSTASH_REDIS_REST_URL");
    expect(problems.join("\n")).toContain("AI_MONTHLY_SPEND_LIMIT_USD");

    const env = parseServerEnv({
      ...liveBase,
      ...productionExtras,
      NODE_ENV: "production",
      APP_ENV: "production",
      APP_MODE: "live",
      VERCEL_ENV: "production",
    });
    expect(env.isMock).toBe(false);
  });

  it("never includes secret values in error messages", () => {
    try {
      parseServerEnv({
        ...liveBase,
        APP_ENV: "production",
        APP_MODE: "mock",
        SESSION_SIGNING_SECRET: SECRET.slice(0, 10),
      });
      expect.unreachable();
    } catch (error) {
      expect(String((error as Error).message)).not.toContain(SECRET.slice(0, 10));
      expect(String((error as Error).message)).not.toContain(SECRET);
    }
  });

  it("allows preliminary knowledge only in development and test", () => {
    expect(
      parseServerEnv({ APP_ENV: "development", KNOWLEDGE_ALLOW_PRELIMINARY: "true" })
        .allowPreliminaryKnowledge,
    ).toBe(true);
    expect(parseServerEnv({ APP_ENV: "development" }).allowPreliminaryKnowledge).toBe(false);
    const problems = problemsOf({
      ...liveBase,
      APP_ENV: "staging",
      APP_MODE: "live",
      KNOWLEDGE_ALLOW_PRELIMINARY: "true",
    });
    expect(problems.join()).toContain("KNOWLEDGE_ALLOW_PRELIMINARY");
  });

  it("public summary exposes no credentials", () => {
    const env = parseServerEnv({ ...liveBase, APP_ENV: "development", APP_MODE: "live" });
    const json = JSON.stringify(publicEnvSummary(env));
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain("sb_secret");
  });
});
