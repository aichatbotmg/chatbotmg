import Link from "next/link";
import { Suspense } from "react";

import {
  Badge,
  Card,
  Empty,
  Loading,
  PageHeader,
  Pagination,
  btn,
  formatDate,
  input,
  readParams,
} from "@/components/admin/ui";
import { requireAdmin } from "@/features/admin/auth";
import { listConversations, PAGE_SIZE } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Conversations" };

export default function ConversationsPage(props: PageProps<"/admin/conversations">) {
  return (
    <Suspense fallback={<Loading />}>
      <Conversations {...props} />
    </Suspense>
  );
}

async function Conversations({ searchParams }: PageProps<"/admin/conversations">) {
  const admin = await requireAdmin("conversations");
  const { one, page } = readParams(await searchParams);
  const q = one("q")?.trim().slice(0, 100) || null;
  const rows = await withAdminUser(admin.id, (tx) => listConversations(tx, { page, search: q }));
  return (
    <>
      <PageHeader
        title="Conversations"
        description="What customers asked and what the chatbot answered."
      />
      <form className="mb-4 flex gap-2" role="search">
        <input
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search messages…"
          className={`${input} max-w-sm`}
        />
        <button type="submit" className={btn.secondary}>
          Search
        </button>
      </form>
      <Card>
        {rows.length === 0 ? (
          <Empty>No conversations{q ? " match your search" : " yet"}.</Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.slice(0, PAGE_SIZE).map((c) => (
              <li key={c.id}>
                <Link
                  href={`/admin/conversations/${c.id}`}
                  className="block py-2.5 hover:bg-gray-50"
                >
                  <p className="truncate text-sm text-gray-900">
                    {c.first_question ?? "(no question)"}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    {formatDate(c.last_active_at)} · {c.site} · {c.message_count} questions
                    {c.has_lead ? <Badge tone="green">lead</Badge> : null}
                    {c.gaps ? <Badge tone="amber">{c.gaps} unanswered</Badge> : null}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={page}
          hasMore={rows.length > PAGE_SIZE}
          makeHref={(p) =>
            `/admin/conversations?page=${p}${q ? `&q=${encodeURIComponent(q)}` : ""}`
          }
        />
      </Card>
    </>
  );
}
