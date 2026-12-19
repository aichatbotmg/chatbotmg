/**
 * Applies `supabase/migrations/*.sql` directly to a hosted Postgres database (e.g. hosted
 * Supabase), bypassing the Supabase CLI. Use this when you are NOT running local Docker
 * Supabase and instead point `DATABASE_URL_ADMIN` (in `.env.local`) at a hosted project.
 *
 * Idempotent: records each applied filename in `public._schema_migrations` and skips files
 * already applied. Each file runs as a single statement batch (implicit transaction).
 *
 * Usage: pnpm db:migrate:hosted
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { connect } from "../../src/lib/db/connect";

const MIGRATIONS_DIR = join("supabase", "migrations");

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) {
    console.error(
      "DATABASE_URL_ADMIN is not set in .env.local. Set it to your hosted project's " +
        "direct connection string (postgres user) first.",
    );
    process.exit(1);
  }

  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (files.length === 0) {
    console.error(`No .sql files found in ${MIGRATIONS_DIR}`);
    process.exit(1);
  }

  const sql = connect(url, { max: 1 });
  try {
    await sql`
      create table if not exists public._schema_migrations (
        filename text primary key,
        applied_at timestamptz not null default now()
      )
    `;
    const applied = new Set(
      (await sql<{ filename: string }[]>`select filename from public._schema_migrations`).map(
        (r) => r.filename,
      ),
    );

    for (const file of files) {
      if (applied.has(file)) {
        console.info(`  skip (already applied): ${file}`);
        continue;
      }
      console.info(`  applying: ${file}`);
      await sql.file(join(MIGRATIONS_DIR, file));
      await sql`
        insert into public._schema_migrations (filename) values (${file})
      `;
    }
    console.info(
      `Done: ${files.length - applied.size} applied, ${applied.size} already up to date.`,
    );
  } finally {
    await sql.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
