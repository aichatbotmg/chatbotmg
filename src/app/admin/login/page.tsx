import type { Metadata } from "next";
import { Suspense } from "react";

import { loginAction } from "../actions";
import { btn, input } from "@/components/admin/ui";

export const metadata: Metadata = {
  title: "Sign in · Mahavir Assistant admin",
  robots: { index: false, follow: false },
};

const ERRORS: Record<string, string> = {
  missing: "Enter your email and password.",
  invalid: "Wrong email or password.",
  not_admin:
    "This account has no active admin access. Run `pnpm admin:check -- --email <your email>` to see why.",
  db_error:
    "Password accepted, but the admin database check failed (see the server terminal). Run `pnpm admin:check -- --email <your email>`.",
  rate_limited: "Too many attempts. Please wait 15 minutes and try again.",
  unavailable:
    "Sign-in service is unreachable. Check the Supabase settings and your internet connection.",
};

export default function LoginPage(props: PageProps<"/admin/login">) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-gray-900">Mahavir Assistant · Admin</h1>
        <p className="mt-1 text-sm text-gray-600">Sign in with your staff account.</p>
        <Suspense fallback={null}>
          <LoginError {...props} />
        </Suspense>
        <form action={loginAction} className="mt-4 space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-700">Email</span>
            <input name="email" type="email" autoComplete="username" required className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-gray-700">Password</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={input}
            />
          </label>
          <button type="submit" className={`${btn.primary} w-full py-2`}>
            Sign in
          </button>
        </form>
      </div>
    </main>
  );
}

async function LoginError({ searchParams }: PageProps<"/admin/login">) {
  const sp = await searchParams;
  const code = typeof sp.error === "string" ? sp.error : null;
  if (!code) return null;
  return (
    <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
      {ERRORS[code] ?? "Sign-in failed."}
    </p>
  );
}
