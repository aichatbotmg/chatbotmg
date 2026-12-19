import Link from "next/link";
import { Suspense } from "react";

import { updateGapAction } from "../../actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import {
  Badge,
  Card,
  Empty,
  Flash,
  Loading,
  PageHeader,
  Pagination,
  btn,
  formatDate,
  input,
  readParams,
} from "@/components/admin/ui";
import { canAccess, requireAdmin } from "@/features/admin/auth";
import { listGaps, PAGE_SIZE } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Unanswered questions" };

const REASONS: Record<string, { label: string; tone: "amber" | "red" | "gray" | "blue" }> = {
  no_knowledge: { label: "No knowledge", tone: "red" },
  low_confidence: { label: "Said not available", tone: "amber" },
  out_of_scope: { label: "Off-topic", tone: "gray" },
  stale_knowledge: { label: "Outdated", tone: "amber" },
  conflicting_knowledge: { label: "Conflicting", tone: "red" },
  negative_feedback: { label: "Thumbs down", tone: "blue" },
};

export default function GapsPage(props: PageProps<"/admin/gaps">) {
  return (
    <Suspense fallback={<Loading />}>
      <Gaps {...props} />
    </Suspense>
  );
}

async function Gaps({ searchParams }: PageProps<"/admin/gaps">) {
  const admin = await requireAdmin("gaps");
  const { one, page, ok, error } = readParams(await searchParams);
  const statusParam = one("status");
  const status = statusParam === "resolved" || statusParam === "ignored" ? statusParam : "open";
  const reasonParam = one("reason");
  const reason = reasonParam && reasonParam in REASONS ? reasonParam : null;
  const rows = await withAdminUser(admin.id, (tx) => listGaps(tx, { status, reason, page }));
  const canEdit = canAccess(admin.role, "knowledge");
  const canOpenChats = canAccess(admin.role, "conversations");
  const href = (p: Record<string, string | null>) => {
    const q = new URLSearchParams();
    const merged = { status, reason, ...p };
    for (const [k, v] of Object.entries(merged))
      if (v && !(k === "status" && v === "open")) q.set(k, v);
    const s = q.toString();
    return `/admin/gaps${s ? `?${s}` : ""}`;
  };
  const back = href({ page: page > 1 ? String(page) : null });

  return (
    <>
      <PageHeader
        title="Unanswered questions"
        description="Questions the chatbot could not answer from your knowledge. Add the missing facts or an FAQ, then mark them resolved."
      />
      <Flash ok={ok} error={error} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {(["open", "resolved", "ignored"] as const).map((s) => (
          <Link
            key={s}
            href={href({ status: s, page: null })}
            className={s === status ? btn.primary : btn.secondary}
          >
            {s}
          </Link>
        ))}
        <span className="mx-2 border-l border-gray-300" />
        <Link
          href={href({ reason: null, page: null })}
          className={reason ? btn.secondary : btn.primary}
        >
          all reasons
        </Link>
        {Object.entries(REASONS)
          .slice(0, 3)
          .map(([k, v]) => (
            <Link
              key={k}
              href={href({ reason: k, page: null })}
              className={reason === k ? btn.primary : btn.secondary}
            >
              {v.label}
            </Link>
          ))}
      </div>
      <Card>
        {rows.length === 0 ? (
          <Empty>Nothing here. 🎉</Empty>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.slice(0, PAGE_SIZE).map((g) => (
              <li key={g.id} className="py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900">{g.question}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      <Badge tone={REASONS[g.reason]?.tone ?? "gray"}>
                        {REASONS[g.reason]?.label ?? g.reason}
                      </Badge>
                      {formatDate(g.created_at)} · {g.site ?? "—"}
                      {g.session_id && canOpenChats ? (
                        <Link href={`/admin/conversations/${g.session_id}`} className={btn.link}>
                          view conversation
                        </Link>
                      ) : null}
                    </p>
                    {g.resolution_note ? (
                      <p className="mt-1 text-xs text-gray-700">Note: {g.resolution_note}</p>
                    ) : null}
                  </div>
                  {canEdit ? (
                    <form action={updateGapAction} className="flex flex-wrap items-center gap-2">
                      <input type="hidden" name="id" value={g.id} />
                      <input type="hidden" name="back" value={back} />
                      {status === "open" ? (
                        <>
                          <input
                            name="note"
                            placeholder="What did you change? (optional)"
                            className={`${input} w-56`}
                          />
                          <button
                            name="status"
                            value="resolved"
                            type="submit"
                            className={btn.primary}
                          >
                            Resolved
                          </button>
                          <button
                            name="status"
                            value="ignored"
                            type="submit"
                            className={btn.secondary}
                          >
                            Ignore
                          </button>
                        </>
                      ) : (
                        <>
                          <input type="hidden" name="status" value="open" />
                          <ConfirmButton className={btn.secondary}>Reopen</ConfirmButton>
                        </>
                      )}
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={page}
          hasMore={rows.length > PAGE_SIZE}
          makeHref={(p) => href({ page: String(p) })}
        />
      </Card>
    </>
  );
}
