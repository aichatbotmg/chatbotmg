import Link from "next/link";
import { Suspense } from "react";

import { createProjectAction } from "../../actions";
import {
  Badge,
  Card,
  Flash,
  Loading,
  PageHeader,
  btn,
  formatDate,
  input,
  readParams,
} from "@/components/admin/ui";
import { requireAdmin } from "@/features/admin/auth";
import { listScopes, type ScopeSummary } from "@/features/admin/knowledge";
import { withAdminUser } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env/server";

export const metadata = { title: "Knowledge" };

export default function KnowledgePage(props: PageProps<"/admin/knowledge">) {
  return (
    <Suspense fallback={<Loading />}>
      <Knowledge {...props} />
    </Suspense>
  );
}

function LiveBadge({ s, preliminaryVisible }: { s: ScopeSummary; preliminaryVisible: boolean }) {
  if (s.archived) return <Badge tone="gray">Hidden</Badge>;
  if (s.liveApproved) return <Badge tone="green">Approved v{s.liveApproved.number}</Badge>;
  if (s.livePreliminary)
    return (
      <Badge tone="amber">
        Preliminary only{preliminaryVisible ? "" : " (not shown to customers)"}
      </Badge>
    );
  return <Badge tone="red">Not published</Badge>;
}

async function Knowledge({ searchParams }: PageProps<"/admin/knowledge">) {
  const admin = await requireAdmin("knowledge");
  const { ok, error } = readParams(await searchParams);
  const preliminaryVisible = getServerEnv().allowPreliminaryKnowledge;
  const scopes = await withAdminUser(admin.id, (tx) => listScopes(tx));
  const projects = scopes.filter((s) => s.ref.type === "project");

  return (
    <>
      <PageHeader
        title="Knowledge"
        description="Everything the chatbot knows. Edit opens a draft; customers see changes only after you publish."
      />
      <Flash ok={ok} error={error} />
      <Card className="mb-6 border-blue-200 bg-blue-50">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-blue-950">
          <li>
            Open a project (or the company) and press <b>Edit</b> — a draft copy is made.
          </li>
          <li>
            Update details, unit types, <b>verified</b> prices, availability, amenities, links and
            FAQs.
          </li>
          <li>
            Press <b>Publish</b>. The chatbot switches to the new version instantly; older versions
            can be restored any time.
          </li>
        </ol>
      </Card>

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm">
        <table className="min-w-full divide-y divide-gray-200 text-sm">
          <thead className="bg-gray-50 text-left text-xs text-gray-600 uppercase">
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Chatbot uses</th>
              <th className="px-3 py-2">Draft</th>
              <th className="px-3 py-2">Last published</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {scopes.map((s) => (
              <tr key={s.ref.slug} className={s.archived ? "opacity-60" : undefined}>
                <td className="px-3 py-2">
                  <Link
                    href={`/admin/knowledge/${s.ref.slug}`}
                    className="font-medium text-gray-900 hover:underline"
                  >
                    {s.ref.type === "company" ? `🏢 ${s.name}` : s.name}
                  </Link>
                  <p className="text-xs text-gray-500">
                    {s.ref.type === "company" ? "Company-wide details, contacts, FAQs" : s.ref.slug}
                    {s.parentSlug ? ` · part of ${s.parentSlug}` : ""}
                  </p>
                </td>
                <td className="px-3 py-2">
                  <LiveBadge s={s} preliminaryVisible={preliminaryVisible} />
                </td>
                <td className="px-3 py-2">
                  {s.openDraft ? (
                    <Badge tone={s.openDraft.status === "in_review" ? "blue" : "amber"}>
                      v{s.openDraft.number}{" "}
                      {s.openDraft.status === "in_review" ? "ready to publish" : "draft"}
                    </Badge>
                  ) : (
                    <span className="text-xs text-gray-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-xs text-gray-600">
                  {formatDate(s.live?.publishedAt)}
                </td>
                <td className="px-3 py-2 text-right">
                  <Link href={`/admin/knowledge/${s.ref.slug}`} className={btn.secondary}>
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Card
        className="mt-6"
        title="Add a new project"
        description="Creates a draft; nothing is visible to customers until you publish it."
      >
        <form action={createProjectAction} className="grid gap-3 sm:grid-cols-4">
          <input type="hidden" name="back" value="/admin/knowledge" />
          <label className="sm:col-span-2">
            <span className="mb-1 block text-xs font-medium text-gray-700">Project name *</span>
            <input
              name="name"
              required
              maxLength={120}
              className={input}
              placeholder="e.g. Mahavir Suncity Phase 2"
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-gray-700">Short id *</span>
            <input
              name="slug"
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              className={input}
              placeholder="suncity-phase-2"
            />
          </label>
          <label>
            <span className="mb-1 block text-xs font-medium text-gray-700">Part of (optional)</span>
            <select name="parent" className={input} defaultValue="">
              <option value="">—</option>
              {projects.map((p) => (
                <option key={p.ref.slug} value={p.ref.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <div className="sm:col-span-4">
            <button type="submit" className={btn.primary}>
              Create project
            </button>
          </div>
        </form>
      </Card>
    </>
  );
}
