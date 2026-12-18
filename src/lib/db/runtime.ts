import "server-only";

import { getServerEnv } from "@/lib/env/server";

import { connect, type Sql, type TransactionSql } from "./connect";

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL_CHATBOT_RUNTIME is not set. Run `pnpm db:start` and `pnpm db:env`.");
    this.name = "DatabaseNotConfiguredError";
  }
}

let sql: Sql | undefined;

function runtimeSql(): Sql {
  const url = getServerEnv().supabase.chatbotRuntimeDatabaseUrl;
  if (!url) throw new DatabaseNotConfiguredError();
  sql ??= connect(url, { max: 5 });
  return sql;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getServerEnv().supabase.chatbotRuntimeDatabaseUrl);
}

/**
 * Run queries as `chatbot_runtime` inside one transaction. Preliminary (website-derived)
 * knowledge becomes visible only when KNOWLEDGE_ALLOW_PRELIMINARY is enabled, which the env
 * schema permits in development/test only. The setting is transaction-local.
 */
export async function withRuntime<T>(fn: (tx: TransactionSql) => Promise<T>): Promise<T> {
  const allowPreliminary = getServerEnv().allowPreliminaryKnowledge;
  return (await runtimeSql().begin(async (tx) => {
    await tx`select set_config('app.allow_preliminary_knowledge', ${allowPreliminary ? "on" : ""}, true)`;
    return fn(tx);
  })) as T;
}
