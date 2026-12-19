import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { MessageContent } from "@/components/chatbot/message-content";
import { Badge, Card, Loading, PageHeader, btn, formatDate, num } from "@/components/admin/ui";
import { requireAdmin } from "@/features/admin/auth";
import { getConversation } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Conversation" };

const ROUTE: Record<number, string> = { 0: "instant", 1: "FAQ", 2: "AI", 3: "AI · complex" };

export default function ConversationPage(props: PageProps<"/admin/conversations/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Conversation {...props} />
    </Suspense>
  );
}

async function Conversation({ params }: PageProps<"/admin/conversations/[id]">) {
  const admin = await requireAdmin("conversations");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await withAdminUser(admin.id, (tx) => getConversation(tx, id));
  if (!data) notFound();
  const { session, messages, gaps } = data;
  const gapByMessage = new Map(gaps.map((g) => [String(g.message_id), g]));
  const tokens = messages.reduce((s, m) => s + (m.input_tokens ?? 0) + (m.output_tokens ?? 0), 0);

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/conversations" className={btn.link}>
          ← Conversations
        </Link>
      </p>
      <PageHeader
        title="Conversation"
        description={`${session.site} · started ${formatDate(session.created_at)} · ${session.message_count} questions · ${num.format(tokens)} tokens`}
      />
      <Card>
        <ol className="space-y-3">
          {messages.map((m) => {
            const gap = gapByMessage.get(String(m.id));
            if (m.role === "system_notice")
              return (
                <li key={String(m.id)} className="text-center text-xs text-green-800">
                  — {m.content} {formatDate(m.created_at)} —
                </li>
              );
            return (
              <li key={String(m.id)} className={m.role === "user" ? "flex justify-end" : ""}>
                <div
                  className={
                    m.role === "user"
                      ? "max-w-[80%] rounded-2xl rounded-tr-sm bg-gray-900 px-3 py-2 text-sm whitespace-pre-wrap text-white"
                      : "max-w-[85%] rounded-2xl rounded-tl-sm bg-gray-100 px-3 py-2 text-sm"
                  }
                >
                  {m.role === "user" ? m.content : <MessageContent text={m.content} />}
                  <p
                    className={`mt-1 flex flex-wrap gap-2 text-[11px] ${m.role === "user" ? "text-gray-300" : "text-gray-500"}`}
                  >
                    {formatDate(m.created_at)}
                    {m.role === "assistant" ? (
                      <>
                        <span>{ROUTE[m.route_level ?? 0] ?? "?"}</span>
                        {m.input_tokens ? (
                          <span>
                            {num.format(m.input_tokens)} in / {num.format(m.output_tokens ?? 0)} out
                            tokens
                          </span>
                        ) : null}
                        {m.latency_ms ? <span>{(m.latency_ms / 1000).toFixed(1)} s</span> : null}
                        {gap ? (
                          <Badge tone="amber">flagged: {gap.reason.replace(/_/g, " ")}</Badge>
                        ) : null}
                      </>
                    ) : m.intent && m.intent !== "knowledge_query" ? (
                      <span>{m.intent.replace(/_/g, " ")}</span>
                    ) : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </Card>
    </>
  );
}
