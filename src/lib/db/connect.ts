/**
 * Postgres connections. Pure module so CLI scripts can use it; request handlers use
 * `./runtime.ts`, which is server-only and always connects as the least-privilege
 * `chatbot_runtime` role.
 */
import postgres from "postgres";

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;

function isLocalHost(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
  } catch {
    return false;
  }
}

export function connect(url: string, options: { max?: number } = {}): Sql {
  return postgres(url, {
    max: options.max ?? 5,
    idle_timeout: 20,
    connect_timeout: 10,
    // Compatible with transaction-mode poolers (Supavisor) in hosted Supabase.
    prepare: false,
    // Custom types (enums, vector) are cast to text in queries; skipping the type-catalogue
    // lookup keeps behaviour identical across Supabase, poolers and the PGlite test server.
    fetch_types: false,
    // Hosted Supabase (and most managed Postgres) requires TLS; local Docker/PGlite does not.
    ssl: isLocalHost(url) ? false : "require",
    onnotice: () => {},
    types: { bigint: postgres.BigInt },
  });
}
