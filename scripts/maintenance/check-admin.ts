/**
 * Diagnose why an account cannot sign in to the admin panel.
 *
 *   pnpm admin:check -- --email you@company.com
 *
 * Read-only. Checks, in order: the Supabase Auth user, its admin_profiles row, the database
 * migration, and the exact query the login performs (as the `authenticated` role, under RLS).
 */
import { existsSync } from "node:fs";

import { connect, runAsAuthUser } from "../../src/lib/db/connect";
import { parseServerEnv } from "../../src/lib/env/schema";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = process.argv.slice(2);
const email = args[args.indexOf("--email") + 1]?.trim().toLowerCase();
const ok = (m: string) => console.info(`  OK   ${m}`);
const bad = (m: string, fix: string) => {
  console.info(`  FAIL ${m}\n       Fix: ${fix}`);
  process.exitCode = 1;
};

async function main() {
  if (!email || email.startsWith("--")) throw new Error("Pass --email <address>.");
  const env = parseServerEnv(process.env);
  const url = env.supabase.adminDatabaseUrl;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set in .env.local.");
  const sql = connect(url, { max: 1 });
  console.info(`Checking admin access for ${email}\n`);
  try {
    const users = await sql<{ id: string; email: string; confirmed: boolean }[]>`
      select id, email, (email_confirmed_at is not null) as confirmed
      from auth.users where lower(email) = ${email}`;
    const user = users[0];
    if (!user) {
      bad(
        "No Supabase Auth user with this email.",
        "Authentication -> Users -> Add user (tick Auto confirm).",
      );
      return;
    }
    ok(`Auth user exists: ${user.id}`);
    if (user.confirmed) ok("Email confirmed");
    else
      bad(
        "Email is not confirmed, so password sign-in is refused.",
        "Supabase dashboard -> the user -> Confirm email (or recreate with Auto confirm).",
      );

    const profiles = await sql<{ user_id: string; role: string; is_active: boolean }[]>`
      select user_id, role::text as role, is_active from public.admin_profiles`;
    const mine = profiles.find((p) => p.user_id === user.id);
    if (!mine) {
      bad(
        `No admin_profiles row with user_id = ${user.id}.` +
          (profiles.length
            ? ` Existing rows use: ${profiles.map((p) => p.user_id).join(", ")}`
            : ""),
        `pnpm admin:grant -- --email ${email} --role super_admin --name "Your Name"`,
      );
    } else {
      ok(`admin_profiles row found: role ${mine.role}`);
      if (mine.is_active) ok("Profile is active");
      else
        bad(
          "Profile is_active = false.",
          `pnpm admin:grant -- --email ${email} --role ${mine.role}`,
        );
    }

    const [mig] = await sql<{ n: number }[]>`
      select count(*)::int as n from pg_proc where proname = 'admin_dashboard_counts'`;
    if (mig?.n) ok("Migration 20261219000800 is applied");
    else bad("Migration 20261219000800 is not applied.", "pnpm db:migrate:hosted");

    const [member] = await sql<{ yes: boolean; who: string }[]>`
      select pg_has_role(current_user, 'authenticated', 'member') as yes, current_user as who`;
    if (member?.yes) ok(`Database user '${member.who}' can switch to the 'authenticated' role`);
    else
      bad(
        `Database user '${member?.who}' cannot switch to 'authenticated'.`,
        `In the Supabase SQL editor run: grant authenticated to ${member?.who};`,
      );

    try {
      const seen = await runAsAuthUser(
        sql,
        user.id,
        (tx) => tx<{ role: string; is_active: boolean }[]>`
        select role::text as role, is_active from public.admin_profiles where user_id = ${user.id}`,
      );
      if (seen[0]?.is_active) ok(`Login query works: signed in as ${seen[0].role}`);
      else
        bad(
          "Login query ran but returned no active profile (RLS).",
          "Check the rows above; the user_id must match exactly.",
        );
    } catch (e) {
      bad(
        `Login query failed: ${e instanceof Error ? e.message : String(e)}`,
        "Send this message to your developer.",
      );
    }
  } finally {
    await sql.end();
  }
  if (!process.exitCode)
    console.info("\nAll checks passed. If sign-in still fails, restart `pnpm dev` and try again.");
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
