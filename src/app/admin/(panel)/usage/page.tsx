import { Suspense } from "react";

import { addPriceAction } from "../../actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import {
  Card,
  Empty,
  Flash,
  Loading,
  PageHeader,
  Stat,
  formatDate,
  input,
  num,
  readParams,
  usd,
} from "@/components/admin/ui";
import { canAccess, requireAdmin } from "@/features/admin/auth";
import { dashboardCounts, listPrices, usageByDay } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";
import { getServerEnv } from "@/lib/env/server";

export const metadata = { title: "Usage & cost" };

export default function UsagePage(props: PageProps<"/admin/usage">) {
  return (
    <Suspense fallback={<Loading />}>
      <Usage {...props} />
    </Suspense>
  );
}

async function Usage({ searchParams }: PageProps<"/admin/usage">) {
  const admin = await requireAdmin("usage");
  const { ok, error } = readParams(await searchParams);
  const env = getServerEnv();
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const [days, prices, month] = await withAdminUser(admin.id, (tx) =>
    Promise.all([usageByDay(tx, 30), listPrices(tx), dashboardCounts(tx, monthStart)]),
  );
  const models = [env.ai.primaryModel, env.ai.complexModel, env.ai.embedding.model].filter(
    (m, i, all): m is string => Boolean(m) && all.indexOf(m) === i,
  );
  const missingPrices = models.filter((m) => !prices.some((p) => p.model_id === m));
  const chatDays = days.filter((d) => d.purpose.startsWith("chat"));
  const avgIn =
    chatDays.reduce((s, d) => s + d.input_tokens, 0) /
    Math.max(
      1,
      chatDays.reduce((s, d) => s + d.calls, 0),
    );
  const avgOut =
    chatDays.reduce((s, d) => s + d.output_tokens, 0) /
    Math.max(
      1,
      chatDays.reduce((s, d) => s + d.calls, 0),
    );
  const reasoning = chatDays.reduce((s, d) => s + d.reasoning_tokens, 0);

  return (
    <>
      <PageHeader
        title="Usage & cost"
        description="Token use and estimated AI cost (estimates from the prices below, not invoices)."
      />
      <Flash ok={ok} error={error} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Cost this month"
          value={usd(month.cost_usd)}
          hint={
            env.ai.monthlySpendLimitUsd
              ? `limit $${env.ai.monthlySpendLimitUsd}`
              : "no monthly limit set"
          }
        />
        <Stat
          label="Daily limit"
          value={env.ai.dailySpendLimitUsd ? `$${env.ai.dailySpendLimitUsd}` : "not set"}
          hint="AI_DAILY_SPEND_LIMIT_USD"
        />
        <Stat
          label="Avg tokens in / out"
          value={`${num.format(Math.round(avgIn))} / ${num.format(Math.round(avgOut))}`}
          hint="per AI answer, last 30 days"
        />
        <Stat
          label="Thinking tokens"
          value={num.format(reasoning)}
          hint={`chat: ${env.ai.thinking.chat}, complex: ${env.ai.thinking.complex}`}
        />
      </div>

      {missingPrices.length > 0 ? (
        <p className="mt-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          No price entered for: <b>{missingPrices.join(", ")}</b>. Costs show as “—” until you add
          the model’s current price per million tokens (from the provider’s pricing page) below.
        </p>
      ) : null}

      <Card className="mt-6" title="Last 30 days (India time)">
        {days.length === 0 ? (
          <Empty>No AI calls yet.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-gray-500 uppercase">
                <tr>
                  <th className="py-1 pr-3">Day</th>
                  <th className="py-1 pr-3">Model</th>
                  <th className="py-1 pr-3">Purpose</th>
                  <th className="py-1 pr-3 text-right">Calls</th>
                  <th className="py-1 pr-3 text-right">Input</th>
                  <th className="py-1 pr-3 text-right">Cached</th>
                  <th className="py-1 pr-3 text-right">Output</th>
                  <th className="py-1 pr-3 text-right">Cost</th>
                  <th className="py-1 pr-3 text-right">Avg time</th>
                  <th className="py-1 pr-3 text-right">Errors</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {days.map((d) => (
                  <tr key={`${d.day}-${d.model_id}-${d.purpose}`}>
                    <td className="py-1.5 pr-3">{d.day}</td>
                    <td className="py-1.5 pr-3">{d.model_id}</td>
                    <td className="py-1.5 pr-3">{d.purpose.replace(/_/g, " ")}</td>
                    <td className="py-1.5 pr-3 text-right">{num.format(d.calls)}</td>
                    <td className="py-1.5 pr-3 text-right">{num.format(d.input_tokens)}</td>
                    <td className="py-1.5 pr-3 text-right">{num.format(d.cached_tokens)}</td>
                    <td className="py-1.5 pr-3 text-right">{num.format(d.output_tokens)}</td>
                    <td className="py-1.5 pr-3 text-right">
                      {d.unpriced === d.calls ? "—" : usd(d.cost_usd)}
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      {d.avg_latency_ms ? `${(d.avg_latency_ms / 1000).toFixed(1)} s` : "—"}
                    </td>
                    <td className="py-1.5 pr-3 text-right">{d.errors || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        className="mt-6"
        title="Model prices (USD per 1 million tokens)"
        description="Used for cost estimates and the spending limits. Check the provider's pricing page."
      >
        {prices.length === 0 ? (
          <Empty>No prices yet.</Empty>
        ) : (
          <table className="mb-4 min-w-full text-sm tabular-nums">
            <thead className="text-left text-xs text-gray-500 uppercase">
              <tr>
                <th className="py-1 pr-3">Provider</th>
                <th className="py-1 pr-3">Model</th>
                <th className="py-1 pr-3 text-right">Input</th>
                <th className="py-1 pr-3 text-right">Cached input</th>
                <th className="py-1 pr-3 text-right">Output</th>
                <th className="py-1 pr-3">From</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {prices.map((p) => (
                <tr key={p.id}>
                  <td className="py-1.5 pr-3">{p.provider}</td>
                  <td className="py-1.5 pr-3">{p.model_id}</td>
                  <td className="py-1.5 pr-3 text-right">${Number(p.input_usd_per_million)}</td>
                  <td className="py-1.5 pr-3 text-right">
                    {p.cached_input_usd_per_million
                      ? `$${Number(p.cached_input_usd_per_million)}`
                      : "—"}
                  </td>
                  <td className="py-1.5 pr-3 text-right">${Number(p.output_usd_per_million)}</td>
                  <td className="py-1.5 pr-3">{formatDate(p.effective_from).slice(0, 11)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {canAccess(admin.role, "pricing") ? (
          <form action={addPriceAction} className="grid gap-3 sm:grid-cols-6">
            <input type="hidden" name="back" value="/admin/usage" />
            <label className="sm:col-span-1">
              <span className="mb-1 block text-xs font-medium text-gray-700">Provider</span>
              <select
                name="provider"
                defaultValue={env.ai.primaryProvider ?? "google"}
                className={input}
              >
                <option value="google">google</option>
                <option value="openai">openai</option>
                <option value="anthropic">anthropic</option>
                <option value="mock">mock</option>
              </select>
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-gray-700">Model id</span>
              <input
                name="modelId"
                required
                list="known-models"
                defaultValue={missingPrices[0] ?? ""}
                className={input}
              />
              <datalist id="known-models">
                {models.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-gray-700">Input $/M</span>
              <input name="input" required inputMode="decimal" className={input} />
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-gray-700">Cached $/M</span>
              <input name="cached" inputMode="decimal" className={input} />
            </label>
            <label>
              <span className="mb-1 block text-xs font-medium text-gray-700">Output $/M</span>
              <input name="output" required inputMode="decimal" className={input} />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-gray-700">Effective from</span>
              <input
                name="effectiveFrom"
                type="date"
                required
                defaultValue="2026-01-01"
                className={input}
              />
            </label>
            <label className="sm:col-span-4">
              <span className="mb-1 block text-xs font-medium text-gray-700">
                Source (pricing page link)
              </span>
              <input name="sourceUrl" type="url" placeholder="https://" className={input} />
            </label>
            <div className="sm:col-span-6">
              <ConfirmButton className="rounded-md bg-gray-900 px-3 py-1.5 text-sm font-medium text-white">
                Save price
              </ConfirmButton>
            </div>
          </form>
        ) : null}
      </Card>
    </>
  );
}
