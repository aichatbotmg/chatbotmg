/**
 * Give a Supabase Auth user access to the admin panel (or change their role).
 *
 *   pnpm admin:grant -- --email owner@mahavirgroup.example --role super_admin --name "Owner Name"
 *   pnpm admin:grant -- --email someone@example.com --deactivate
 *
 * The user must exist first: Supabase dashboard -> Authentication -> Users -> Add user
 * (tick "Auto confirm"). Uses DATABASE_URL_ADMIN from .env.local; nothing is sent elsewhere.
 * Roles: super_admin, knowledge_manager, sales, analyst.
 */
import { existsSync } from "node:fs";

import { connect } from "../../src/lib/db/connect";
import { parseServerEnv } from "../../src/lib/env/schema";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const ROLES = ["super_admin", "knowledge_manager", "sales", "analyst"] as const;
const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const role = arg("role") ?? "knowledge_manager";
  const deactivate = args.includes("--deactivate");
  if (!email) throw new Error("Pass --email <address>.");
  if (!(ROLES as readonly string[]).includes(role))
    throw new Error(`--role must be one of ${ROLES.join(", ")}.`);
  const env = parseServerEnv(process.env);
  const url = env.supabase.adminDatabaseUrl;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set in .env.local.");
  const sql = connect(url, { max: 1 });
  try {
    const [user] = await sql<
      { id: string }[]
    >`select id from auth.users where lower(email) = ${email}`;
    if (!user) {
      throw new Error(
        `No Supabase Auth user with email ${email}. Create it first: Supabase dashboard -> Authentication -> Users -> Add user (tick "Auto confirm").`,
      );
    }
    const name = arg("name") ?? email.split("@")[0]!;
    await sql`
      insert into public.admin_profiles (user_id, display_name, role, is_active)
      values (${user.id}, ${name}, ${role}, ${!deactivate})
      on conflict (user_id) do update
        set role = excluded.role, is_active = excluded.is_active,
            display_name = coalesce(${arg("name") ?? null}, public.admin_profiles.display_name)`;
    console.info(
      deactivate
        ? `Deactivated admin access for ${email}.`
        : `${email} is now '${role}'. Sign in at ${env.appUrl ?? "http://localhost:3000"}/admin/login`,
    );
  } finally {
    await sql.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
