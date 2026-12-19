/**
 * In-memory PostgreSQL (PGlite + pgvector + pg_trgm) with a minimal emulation of the
 * Supabase roles and auth schema, so migrations and RLS policies can be tested without
 * Docker or a Supabase account. It is NOT a full Supabase environment: Storage, PostgREST
 * and real JWT handling are not emulated. Final verification happens against Supabase.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";

const SUPABASE_SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to public;
  grant execute on function auth.uid() to public;
  -- Like current Supabase projects: new tables are NOT granted to anon/authenticated by default,
  -- so migrations must grant what they need explicitly.
  alter default privileges in schema public grant all on tables to service_role;
  alter default privileges in schema public grant all on sequences to service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
`;

export const MIGRATIONS_DIR = "supabase/migrations";

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export async function createMigratedDatabase(options: { seed?: boolean } = {}): Promise<PGlite> {
  const db = new PGlite({ extensions: { vector, pg_trgm } });
  await db.exec(SUPABASE_SHIM);
  await db.exec("set search_path = public, extensions;");
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }
  if (options.seed) await db.exec(readFileSync("supabase/seed.sql", "utf8"));
  return db;
}

/** Run `fn` as a database role, optionally as a specific Supabase Auth user. */
export async function asRole<T>(
  db: PGlite,
  role: "anon" | "authenticated" | "chatbot_runtime",
  userId: string | null,
  fn: () => Promise<T>,
): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [userId ?? ""]);
  await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

/**
 * Expose a migrated PGlite database over the Postgres wire protocol so application code using
 * the real `postgres` client can be tested end to end. PGlite runs one session at a time, so
 * clients must use max: 1 connection.
 */
export async function startPgliteServer(db: PGlite, port: number) {
  const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
  const server = new PGLiteSocketServer({ db, port, host: "127.0.0.1" });
  await server.start();
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
    stop: () => server.stop(),
  };
}
