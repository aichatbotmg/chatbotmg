/**
 * Hosted-project counterpart to `pnpm db:env` (`scripts/maintenance/setup-local-env.ts`).
 *
 * Use this when `.env.local` already has `DATABASE_URL_ADMIN` pointing at a hosted Supabase
 * project's direct connection (postgres user), plus `NEXT_PUBLIC_SUPABASE_URL`,
 * `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` set manually from the
 * project's dashboard. Run `pnpm db:migrate:hosted` first so the `chatbot_runtime` role exists.
 *
 * 1. Gives `chatbot_runtime` a fresh random password on the hosted database.
 * 2. Writes `DATABASE_URL_CHATBOT_RUNTIME` into `.env.local` (every other line untouched).
 *
 * Usage: pnpm db:env:hosted
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { connect } from "../../src/lib/db/connect";

const ENV_FILE = ".env.local";

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

async function main() {
  const adminUrl = process.env.DATABASE_URL_ADMIN;
  if (!adminUrl) {
    console.error(
      `DATABASE_URL_ADMIN is not set in ${ENV_FILE}. Set it to your hosted project's direct ` +
        "connection string (postgres user), then run `pnpm db:migrate:hosted` first.",
    );
    process.exit(1);
  }

  const password = randomBytes(24).toString("base64url");
  const sql = connect(adminUrl, { max: 1 });
  try {
    await sql.unsafe(`alter role chatbot_runtime with login password '${password}'`);
  } catch (e) {
    console.error(
      "Could not set the chatbot_runtime password. Did `pnpm db:migrate:hosted` run " +
        "successfully first (it creates this role)?",
    );
    throw e;
  } finally {
    await sql.end();
  }

  const db = new URL(adminUrl);
  const runtimeUrl = `postgresql://chatbot_runtime:${password}@${db.host}${db.pathname}`;

  const updates: Record<string, string> = { DATABASE_URL_CHATBOT_RUNTIME: runtimeUrl };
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
