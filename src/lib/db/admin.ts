import "server-only";

import { getServerEnv } from "@/lib/env/server";

import { connect, runAsAuthUser, type Sql, type TransactionSql } from "./connect";

/**
 * Database access for the admin panel.
 *
 * Every admin query runs inside a transaction that switches to the `authenticated` role and
 * carries the signed-in Supabase user's id as JWT claims, exactly like Supabase's own API does.
 * Row Level Security therefore decides what each admin can read or change (roles in
 * admin_profiles), so a bug in a page cannot leak data the role may not see (ADR 0010).
 *
 * The connection itself uses DATABASE_URL_ADMIN (server-side only, never sent to a browser).
 */
let sql: Sql | undefined;

export class AdminDatabaseNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL_ADMIN is not set; the admin panel needs it (server-side only).");
    this.name = "AdminDatabaseNotConfiguredError";
  }
}

function adminSql(): Sql {
  const url = getServerEnv().supabase.adminDatabaseUrl;
  if (!url) throw new AdminDatabaseNotConfiguredError();
  sql ??= connect(url, { max: 3 });
  return sql;
}

export function isAdminDatabaseConfigured(): boolean {
  return Boolean(getServerEnv().supabase.adminDatabaseUrl);
}

/** Run `fn` as the given Supabase Auth user (role `authenticated`, RLS enforced). */
export function withAdminUser<T>(
  userId: string,
  fn: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  return runAsAuthUser(adminSql(), userId, fn);
}
