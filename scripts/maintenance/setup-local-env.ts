/**
 * Local setup helper (`pnpm db:env`). Requires local Supabase to be running (`pnpm db:start`).
 * 1. Reads connection details from `supabase status`.
 * 2. Gives the least-privilege `chatbot_runtime` role a random local password (login enabled).
 * 3. Writes/updates the Supabase and database variables in `.env.local`, keeping every other line
 *    (such as your AI API key) untouched. Never prints secrets.
 */
import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import postgres from "postgres";

const ENV_FILE = ".env.local";

function supabaseStatus(): Record<string, string> {
  const out = execSync("pnpm exec supabase status -o json", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const start = out.indexOf("{");
  return JSON.parse(out.slice(start)) as Record<string, string>;
}

function pick(status: Record<string, string>, ...keys: string[]): string {
  for (const k of keys) if (status[k]) return status[k];
  throw new Error(`supabase status did not report any of: ${keys.join(", ")}`);
}

async function main() {
  let status: Record<string, string>;
  try {
    status = supabaseStatus();
  } catch {
    console.error(
      "Could not read `supabase status`. Is Docker running and did `pnpm db:start` succeed?",
    );
    process.exit(1);
  }
  const apiUrl = pick(status, "API_URL", "api_url");
  const dbUrl = pick(status, "DB_URL", "db_url");
  const publishable = pick(status, "PUBLISHABLE_KEY", "ANON_KEY", "anon_key");
  const secret = pick(status, "SECRET_KEY", "SERVICE_ROLE_KEY", "service_role_key");

  const password = randomBytes(24).toString("base64url");
  const sql = postgres(dbUrl, { max: 1, fetch_types: false, onnotice: () => {} });
  try {
    await sql.unsafe(`alter role chatbot_runtime with login password '${password}'`);
  } finally {
    await sql.end();
  }
  const db = new URL(dbUrl);
  const runtimeUrl = `postgresql://chatbot_runtime:${password}@${db.host}${db.pathname}`;

  const updates: Record<string, string> = {
    NEXT_PUBLIC_SUPABASE_URL: apiUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishable,
    SUPABASE_SECRET_KEY: secret,
    DATABASE_URL_ADMIN: dbUrl,
    DATABASE_URL_CHATBOT_RUNTIME: runtimeUrl,
  };
  const lines = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8").split(/\r?\n/) : [];
  const existing = new Map(lines.map((l, i) => [/^([A-Z0-9_]+)=/.exec(l)?.[1], i] as const));
  if (!existing.has("SESSION_SIGNING_SECRET"))
    updates.SESSION_SIGNING_SECRET = randomBytes(48).toString("base64url");
  if (!existing.has("NEXT_PUBLIC_APP_URL")) updates.NEXT_PUBLIC_APP_URL = "http://localhost:3000";

  for (const [key, value] of Object.entries(updates)) {
    const index = existing.get(key);
    if (index !== undefined) lines[index] = `${key}=${value}`;
    else lines.push(`${key}=${value}`);
  }
  writeFileSync(
    ENV_FILE,
    `${lines.filter((l, i) => l !== "" || i < lines.length - 1).join("\n")}\n`,
  );
  console.info(`Updated ${ENV_FILE}: ${Object.keys(updates).join(", ")} (values not shown).`);
}

void main();
