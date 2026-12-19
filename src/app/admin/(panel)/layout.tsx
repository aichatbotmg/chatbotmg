import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { logoutAction } from "../actions";
import { canAccess, getAdmin, type AdminArea } from "@/features/admin/auth";

export const metadata: Metadata = {
  title: { default: "Admin · Mahavir Assistant", template: "%s · Mahavir Assistant admin" },
  robots: { index: false, follow: false },
};

const NAV: { href: string; label: string; area?: AdminArea }[] = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/knowledge", label: "Knowledge", area: "knowledge" },
  { href: "/admin/gaps", label: "Unanswered", area: "gaps" },
  { href: "/admin/conversations", label: "Conversations", area: "conversations" },
  { href: "/admin/leads", label: "Leads", area: "leads" },
  { href: "/admin/usage", label: "Usage & cost", area: "usage" },
  { href: "/admin/team", label: "Team", area: "team" },
];

export default function PanelLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-gray-50 text-gray-900">
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/admin" className="text-sm font-semibold">
            Mahavir Assistant · Admin
          </Link>
          <Suspense fallback={<span className="text-xs text-gray-400">…</span>}>
            <Nav />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

async function Nav() {
  const admin = await getAdmin();
  if (!admin) return null;
  return (
    <>
      <nav className="flex flex-1 flex-wrap gap-1 text-sm" aria-label="Admin">
        {NAV.filter((n) => !n.area || canAccess(admin.role, n.area)).map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="rounded-md px-2 py-1 text-gray-700 hover:bg-gray-100 hover:text-gray-900"
          >
            {n.label}
          </Link>
        ))}
      </nav>
      <form action={logoutAction} className="flex items-center gap-2 text-xs text-gray-600">
        <span>
          {admin.name} · {admin.role.replace(/_/g, " ")}
        </span>
        <button type="submit" className="underline">
          Sign out
        </button>
      </form>
    </>
  );
}
