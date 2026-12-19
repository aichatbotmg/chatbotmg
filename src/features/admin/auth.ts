import "server-only";

import { randomBytes } from "node:crypto";
import { cache } from "react";

import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import type { TransactionSql } from "@/lib/db/connect";
import { withAdminUser } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env/server";

import {
  ADMIN_COOKIE,
  ADMIN_SESSION_HOURS,
  signAdminToken,
  verifyAdminToken,
} from "./session-token";

export type AdminRole = "super_admin" | "knowledge_manager" | "sales" | "analyst";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
}

/** What each role may open in the panel. The database (RLS) enforces the same rules. */
export const ROLE_ACCESS = {
  knowledge: ["super_admin", "knowledge_manager"],
  conversations: ["super_admin", "knowledge_manager"],
  gaps: ["super_admin", "knowledge_manager", "analyst"],
  leads: ["super_admin", "sales"],
  usage: ["super_admin", "analyst"],
  pricing: ["super_admin"],
  team: ["super_admin"],
} as const satisfies Record<string, readonly AdminRole[]>;

export type AdminArea = keyof typeof ROLE_ACCESS;

export function canAccess(role: AdminRole, area: AdminArea): boolean {
  return (ROLE_ACCESS[area] as readonly AdminRole[]).includes(role);
}

let devSecret: string | undefined;

function sessionSecret(): string {
  const env = getServerEnv();
  if (env.sessionSigningSecret) return env.sessionSigningSecret;
  if (env.appMode === "live") throw new Error("SESSION_SIGNING_SECRET is required in live mode.");
  // Mock/dev without a secret: sessions last until the server restarts.
  devSecret ??= randomBytes(32).toString("hex");
  return devSecret;
}

/** For tests and scripts that need a session cookie value (e.g. local smoke tests). */
export function createAdminSessionToken(uid: string, email: string): string {
  return signAdminToken(
    { uid, email, exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_HOURS * 3600, v: 1 },
    sessionSecret(),
  );
}

export async function loadAdminProfile(
  tx: TransactionSql,
  userId: string,
): Promise<{ name: string; role: AdminRole } | null> {
  const [row] = await tx<{ display_name: string; role: AdminRole; is_active: boolean }[]>`
    select display_name, role::text as role, is_active from public.admin_profiles
    where user_id = ${userId}`;
  return row?.is_active ? { name: row.display_name, role: row.role } : null;
}

/** The signed-in, active admin for this request, or null (memoised per request). */
export const getAdmin = cache(async (): Promise<AdminUser | null> => {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  await io(); // expiry check reads the clock: keep it out of the prerendered shell
  const payload = verifyAdminToken(token, sessionSecret());
  if (!payload) return null;
  const profile = await withAdminUser(payload.uid, (tx) => loadAdminProfile(tx, payload.uid));
  return profile ? { id: payload.uid, email: payload.email, ...profile } : null;
});

/** Use at the top of every admin page and server action. */
export async function requireAdmin(area?: AdminArea): Promise<AdminUser> {
  const admin = await getAdmin();
  if (!admin) redirect("/admin/login");
  if (area && !canAccess(admin.role, area)) redirect("/admin?error=no_access");
  return admin;
}

export async function startAdminSession(uid: string, email: string): Promise<void> {
  const env = getServerEnv();
  (await cookies()).set(ADMIN_COOKIE, createAdminSessionToken(uid, email), {
    httpOnly: true,
    sameSite: "lax",
    secure: (env.appUrl ?? "").startsWith("https://"),
    path: "/",
    maxAge: ADMIN_SESSION_HOURS * 3600,
  });
}

export async function endAdminSession(): Promise<void> {
  (await cookies()).delete(ADMIN_COOKIE);
}

/**
 * Verify an email + password with Supabase Auth (public sign-up is disabled; accounts are
 * created by an owner). Returns the user's id, or null for wrong credentials.
 */
export async function verifySupabasePassword(
  email: string,
  password: string,
): Promise<{ id: string; email: string } | null> {
  const env = getServerEnv();
  if (!env.supabase.url || !env.supabase.publishableKey) {
    throw new Error(
      "Supabase Auth is not configured (NEXT_PUBLIC_SUPABASE_URL / publishable key).",
    );
  }
  const res = await fetch(`${env.supabase.url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: env.supabase.publishableKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 400 || res.status === 401 || res.status === 422) return null;
  if (!res.ok) throw new Error(`Supabase Auth returned ${res.status}`);
  const body = (await res.json()) as { user?: { id?: string; email?: string } };
  return body.user?.id ? { id: body.user.id, email: body.user.email ?? email } : null;
}
