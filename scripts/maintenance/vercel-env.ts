/**
 * Build the Vercel production environment from .env.local, ready to paste in one go.
 *
 *   pnpm vercel:env
 *   pnpm vercel:env -- --app-url https://chatbotmg.vercel.app --daily 3 --monthly 50
 *   pnpm vercel:env -- --pooler aws-0-ap-south-1.pooler.supabase.com
 *
 * Writes `.env.vercel` (git-ignored; contains secrets: never commit or share it) and prints the
 * remaining manual steps. Nothing is uploaded anywhere.
 *
 * Why the database URLs change: the direct host db.<ref>.supabase.co is IPv6-only, which Vercel
 * cannot reach, so production uses Supabase's connection pooler (Supavisor, transaction mode,
 * port 6543). The app already disables prepared statements for this mode.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import postgres from "postgres";

import { parseServerEnv } from "../../src/lib/env/schema";

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const REGIONS = [
  "ap-south-1",
  "ap-southeast-1",
  "ap-southeast-2",
  "ap-northeast-1",
  "ap-northeast-2",
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "sa-east-1",
  "eu-central-1",
  "eu-central-2",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-north-1",
];
const VERCEL_REGION: Record<string, string> = {
  "ap-south-1": "bom1 (Mumbai)",
  "ap-southeast-1": "sin1 (Singapore)",
  "ap-southeast-2": "syd1 (Sydney)",
  "ap-northeast-1": "hnd1 (Tokyo)",
  "ap-northeast-2": "icn1 (Seoul)",
  "us-east-1": "iad1 (Washington, D.C.)",
  "us-east-2": "cle1 (Cleveland)",
  "us-west-1": "sfo1 (San Francisco)",
  "us-west-2": "pdx1 (Portland)",
  "ca-central-1": "yul1 (Montréal)",
  "sa-east-1": "gru1 (São Paulo)",
  "eu-central-1": "fra1 (Frankfurt)",
  "eu-west-1": "dub1 (Dublin)",
  "eu-west-2": "lhr1 (London)",
  "eu-west-3": "cdg1 (Paris)",
  "eu-north-1": "arn1 (Stockholm)",
};

function readEnvFile(path: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m?.[1] && m[2] !== undefined && m[2] !== "") out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

function credentials(url: string | undefined): { user: string; password: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return { user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
  } catch {
    return null;
  }
}

const poolerUrl = (host: string, user: string, ref: string, password: string) =>
  `postgresql://${encodeURIComponent(`${user.split(".")[0]}.${ref}`)}:${encodeURIComponent(password)}@${host}:6543/postgres`;

async function canConnect(url: string): Promise<string | null> {
  const sql = postgres(url, {
    max: 1,
    connect_timeout: 8,
    prepare: false,
    ssl: "require",
    onnotice: () => {},
  });
  try {
    await sql`select 1`;
    return null;
  } catch (e) {
    return (e as Error).message;
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {});
  }
}

async function findPooler(ref: string, user: string, password: string): Promise<string | null> {
  const hosts = REGIONS.flatMap((r) => [
    `aws-0-${r}.pooler.supabase.com`,
    `aws-1-${r}.pooler.supabase.com`,
  ]);
  try {
    return await Promise.any(
      hosts.map(async (host) => {
        const err = await canConnect(poolerUrl(host, user, ref, password));
        if (err) throw new Error(err);
        return host;
      }),
    );
  } catch {
    return null;
  }
}

async function main() {
  if (!existsSync(".env.local"))
    throw new Error(".env.local not found. Run this in the project folder.");
  const local = readEnvFile(".env.local");
  const supabaseUrl = local.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const ref = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(supabaseUrl)?.[1];
  if (!ref) throw new Error("NEXT_PUBLIC_SUPABASE_URL in .env.local is not a hosted Supabase URL.");
  const admin = credentials(local.DATABASE_URL_ADMIN);
  const runtime = credentials(local.DATABASE_URL_CHATBOT_RUNTIME);
  if (!admin || !runtime)
    throw new Error("DATABASE_URL_ADMIN / DATABASE_URL_CHATBOT_RUNTIME missing in .env.local.");

  console.info(`Supabase project: ${ref}`);
  let host = arg("pooler");
  if (!host) {
    console.info("Finding your Supabase connection pooler (a few seconds)…");
    host = (await findPooler(ref, admin.user, admin.password)) ?? undefined;
  }
  if (!host) {
    throw new Error(
      "Could not find the pooler automatically. In Supabase: Connect (top bar) -> Transaction pooler, copy the host " +
        "(e.g. aws-0-ap-south-1.pooler.supabase.com) and run: pnpm vercel:env -- --pooler <host>",
    );
  }
  const region = /aws-\d-([a-z0-9-]+)\.pooler/.exec(host)?.[1] ?? "";
  const adminUrl = poolerUrl(host, admin.user, ref, admin.password);
  const runtimeUrl = poolerUrl(host, runtime.user, ref, runtime.password);
  for (const [label, url] of [
    ["admin", adminUrl],
    ["chatbot_runtime", runtimeUrl],
  ] as const) {
    const err = await canConnect(url);
    if (err) throw new Error(`Pooler connection as ${label} failed: ${err}`);
    console.info(`  OK  pooler connection as ${label}`);
  }

  const appUrl = (arg("app-url") ?? "https://chatbotmg.vercel.app").replace(/\/$/, "");
  const env: Record<string, string> = {
    APP_ENV: "production",
    APP_MODE: "live",
    NEXT_PUBLIC_APP_URL: appUrl,
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
    SUPABASE_SECRET_KEY: local.SUPABASE_SECRET_KEY ?? "",
    DATABASE_URL_CHATBOT_RUNTIME: runtimeUrl,
    DATABASE_URL_ADMIN: adminUrl,
    SESSION_SIGNING_SECRET: randomBytes(48).toString("base64url"),
    AI_PRIMARY_PROVIDER: local.AI_PRIMARY_PROVIDER ?? "google",
    AI_PRIMARY_MODEL: local.AI_PRIMARY_MODEL ?? "",
    ...(local.AI_COMPLEX_MODEL ? { AI_COMPLEX_MODEL: local.AI_COMPLEX_MODEL } : {}),
    AI_THINKING_LEVEL: local.AI_THINKING_LEVEL ?? "minimal",
    AI_COMPLEX_THINKING_LEVEL: local.AI_COMPLEX_THINKING_LEVEL ?? "low",
    GOOGLE_GENERATIVE_AI_API_KEY: local.GOOGLE_GENERATIVE_AI_API_KEY ?? "",
    EMBEDDING_PROVIDER: local.EMBEDDING_PROVIDER ?? "google",
    EMBEDDING_MODEL: local.EMBEDDING_MODEL ?? "",
    EMBEDDING_DIMENSIONS: local.EMBEDDING_DIMENSIONS ?? "1536",
    AI_MAX_OUTPUT_TOKENS: local.AI_MAX_OUTPUT_TOKENS ?? "600",
    AI_REQUEST_TIMEOUT_MS: "25000",
    AI_DAILY_SPEND_LIMIT_USD: arg("daily") ?? local.AI_DAILY_SPEND_LIMIT_USD ?? "3",
    AI_MONTHLY_SPEND_LIMIT_USD: arg("monthly") ?? local.AI_MONTHLY_SPEND_LIMIT_USD ?? "50",
  };
  const upstashUrl = local.UPSTASH_REDIS_REST_URL ?? local.KV_REST_API_URL;
  const upstashToken = local.UPSTASH_REDIS_REST_TOKEN ?? local.KV_REST_API_TOKEN;
  if (upstashUrl && upstashToken) {
    env.UPSTASH_REDIS_REST_URL = upstashUrl;
    env.UPSTASH_REDIS_REST_TOKEN = upstashToken;
  }

  const missing = Object.entries(env)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) throw new Error(`Missing in .env.local: ${missing.join(", ")}`);
  // Same validation Vercel's build runs (Upstash may come from the Vercel integration instead).
  parseServerEnv({
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    ...env,
    ...(env.UPSTASH_REDIS_REST_URL
      ? {}
      : { KV_REST_API_URL: "https://placeholder.upstash.io", KV_REST_API_TOKEN: "x" }),
  });

  const body =
    "# Vercel PRODUCTION environment for the Mahavir chatbot. SECRET: do not commit or share.\n" +
    `# Generated ${new Date().toISOString()} by pnpm vercel:env\n` +
    Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join("\n") +
    "\n";
  writeFileSync(".env.vercel", body, { mode: 0o600 });

  console.info(`\nWrote .env.vercel (${Object.keys(env).length} variables). Next steps:\n`);
  console.info(
    [
      "1. Vercel -> Add New -> Project -> import GitHub repo aichatbotmg/chatbotmg (Framework: Next.js; defaults are fine).",
      "2. Before deploying, open 'Environment Variables', click into the Key field and paste the WHOLE",
      "   content of .env.vercel (Vercel splits it into variables). Environment: Production.",
      env.UPSTASH_REDIS_REST_URL
        ? "3. (Upstash already included.)"
        : "3. Storage -> Create Database -> Upstash for Redis (free plan) -> connect it to this project\n" +
          "   (adds KV_REST_API_URL / KV_REST_API_TOKEN automatically; required for production).",
      `4. Settings -> Functions -> Function Region: ${VERCEL_REGION[region] ?? `closest to ${region}`} (same region as your database).`,
      "5. Deploy. Then open <your-url>/api/health and <your-url>/admin/login.",
      `6. If the final URL is not ${appUrl}, re-run: pnpm vercel:env -- --app-url https://<your-url>`,
      "   and update NEXT_PUBLIC_APP_URL in Vercel (keep the same SESSION_SIGNING_SECRET there).",
    ].join("\n"),
  );
}

main().catch((e: unknown) => {
  console.error(`\nERROR: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
