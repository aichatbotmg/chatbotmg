import Link from "next/link";
import { Suspense } from "react";

import {
  Card,
  Empty,
  Flash,
  Loading,
  PageHeader,
  Stat,
  btn,
  formatDate,
  num,
  readParams,
  usd,
} from "@/components/admin/ui";
import { canAccess, requireAdmin } from "@/features/admin/auth";
import { dashboardCounts, daysAgo, listConversations, routeMix } from "@/features/admin/data";
import { listScopes } from "@/features/admin/knowledge";
import { withAdminUser } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env/server";

export const metadata = { title: "Dashboard" };

export default function DashboardPage(props: PageProps<"/admin">) {
  return (
    <Suspense fallback={<Loading />}>
      <Dashboard {...props} />
    </Suspense>
  );
}

const ROUTE_LABEL: Record<string, string> = {
  "0": "Instant reply (no AI)",
  "1": "FAQ answer (no AI)",
  "2": "AI answer",
  "3": "AI comparison",
};

async function Dashboard({ searchParams }: PageProps<"/admin">) {
  const admin = await requireAdmin();
  const { one } = readParams(await searchParams);
  const env = getServerEnv();
  const since = daysAgo(7);
  const today = daysAgo(1);
  const [week, day, mix, recent, scopes] = await withAdminUser(admin.id, async (tx) =>
    Promise.all([
      dashboardCounts(tx, since),
      dashboardCounts(tx, today),
      routeMix(tx, since),
      canAccess(admin.role, "conversations")
        ? listConversations(tx, { page: 1, search: null })
        : Promise.resolve([]),
      canAccess(admin.role, "knowledge") ? listScopes(tx) : Promise.resolve([]),
    ]),
  );
  const totalAnswers = mix.reduce((s, r) => s + r.n, 0);
  const noAi = mix.filter((r) => (r.route_level ?? 0) <= 1).reduce((s, r) => s + r.n, 0);
  const avgTokens = week.ai_calls
    ? Math.round((week.input_tokens + week.output_tokens) / week.ai_calls)
    : 0;
  const preliminaryOnly = scopes.filter((s) => !s.archived && !s.liveApproved);

  return (
    <>
      <PageHeader
        title={`Hello, ${admin.name.split(" ")[0]}`}
        description={`Last 7 days · ${env.isMock ? "MOCK AI mode (answers are simulated)" : `AI: ${env.ai.primaryModel ?? "?"}`}`}
      />
      <Flash
        error={
          one("error") === "no_access"
            ? "Your role does not have access to that page."
            : one("error")
        }
        ok={one("ok")}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Conversations"
          value={num.format(week.sessions)}
          hint={`${num.format(day.sessions)} in last 24 h`}
          href={canAccess(admin.role, "conversations") ? "/admin/conversations" : undefined}
        />
        <Stat
          label="Questions asked"
          value={num.format(week.questions)}
          hint={`${num.format(day.questions)} in last 24 h`}
        />
        <Stat
          label="New leads"
          value={num.format(week.new_leads)}
          hint={`${num.format(week.leads_since)} received this week`}
          href={canAccess(admin.role, "leads") ? "/admin/leads" : undefined}
        />
        <Stat
          label="Unanswered (open)"
          value={num.format(week.open_gaps)}
          hint="Questions the knowledge could not answer"
          href={canAccess(admin.role, "gaps") ? "/admin/gaps" : undefined}
        />
        <Stat
          label="Estimated AI cost"
          value={usd(week.cost_usd)}
          hint={
            week.unpriced_calls
              ? `${week.unpriced_calls} calls without a price — add model prices`
              : `${usd(day.cost_usd)} in last 24 h`
          }
          href={canAccess(admin.role, "usage") ? "/admin/usage" : undefined}
        />
        <Stat
          label="Tokens per AI answer"
          value={num.format(avgTokens)}
          hint={`${num.format(week.ai_calls)} AI calls`}
        />
        <Stat
          label="Answered without AI"
          value={totalAnswers ? `${Math.round((noAi / totalAnswers) * 100)}%` : "—"}
          hint="Greetings, contact, FAQs, call-back requests"
        />
        <Stat
          label="Open drafts"
          value={num.format(week.drafts)}
          hint="Knowledge changes not yet published"
          href={canAccess(admin.role, "knowledge") ? "/admin/knowledge" : undefined}
        />
      </div>

      {preliminaryOnly.length > 0 ? (
        <Card className="mt-6 border-amber-300 bg-amber-50" title="Knowledge still preliminary">
          <p className="text-sm text-amber-900">
            {preliminaryOnly.length} item(s) only have website-derived (preliminary) knowledge. In
            production the chatbot only uses approved knowledge, so these would be invisible to
            customers. Open each one, check the details, and publish:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {preliminaryOnly.map((s) => (
              <Link
                key={s.ref.slug}
                href={`/admin/knowledge/${s.ref.slug}`}
                className={btn.secondary}
              >
                {s.name}
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Recent conversations">
          {recent.length === 0 ? (
            <Empty>No conversations yet.</Empty>
          ) : (
            <ul className="divide-y divide-gray-100">
              {recent.slice(0, 8).map((c) => (
                <li key={c.id} className="py-2">
                  <Link href={`/admin/conversations/${c.id}`} className="block hover:bg-gray-50">
                    <p className="truncate text-sm text-gray-900">
                      {c.first_question ?? "(no question)"}
                    </p>
                    <p className="text-xs text-gray-500">
                      {formatDate(c.last_active_at)} · {c.site} · {c.message_count} messages
                      {c.has_lead ? " · lead" : ""}
                      {c.gaps ? ` · ${c.gaps} unanswered` : ""}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="How answers were produced">
          {totalAnswers === 0 ? (
            <Empty>No answers yet.</Empty>
          ) : (
            <ul className="space-y-2 text-sm">
              {mix.map((r) => (
                <li key={String(r.route_level)} className="flex justify-between">
                  <span>{ROUTE_LABEL[String(r.route_level ?? 0)] ?? `Level ${r.route_level}`}</span>
                  <span className="text-gray-600 tabular-nums">
                    {num.format(r.n)} ({Math.round((r.n / totalAnswers) * 100)}%)
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
