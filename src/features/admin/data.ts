/**
 * Read/write helpers for the admin panel pages other than knowledge. All run as the signed-in
 * admin (RLS decides what each role sees).
 */
import type { TransactionSql } from "@/lib/db/connect";

export const PAGE_SIZE = 30;

/** A point in time `days` ago (kept out of components: render must stay pure). */
export function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

export interface DashboardCounts {
  sessions: number;
  questions: number;
  ai_calls: number;
  input_tokens: number;
  output_tokens: number;
  cost_usd: number;
  unpriced_calls: number;
  open_gaps: number;
  new_leads: number;
  leads_since: number;
  drafts: number;
}

export async function dashboardCounts(tx: TransactionSql, since: Date): Promise<DashboardCounts> {
  const [row] = await tx<{ c: Record<string, number | string> }[]>`
    select public.admin_dashboard_counts(${since}) as c`;
  const c = row?.c ?? {};
  const n = (k: string) => Number(c[k] ?? 0);
  return {
    sessions: n("sessions"),
    questions: n("questions"),
    ai_calls: n("ai_calls"),
    input_tokens: n("input_tokens"),
    output_tokens: n("output_tokens"),
    cost_usd: n("cost_usd"),
    unpriced_calls: n("unpriced_calls"),
    open_gaps: n("open_gaps"),
    new_leads: n("new_leads"),
    leads_since: n("leads_since"),
    drafts: n("drafts"),
  };
}

// ---- Conversations ----------------------------------------------------------------------

export interface ConversationRow {
  id: string;
  site: string;
  created_at: Date;
  last_active_at: Date;
  message_count: number;
  first_question: string | null;
  has_lead: boolean;
  gaps: number;
}

export async function listConversations(
  tx: TransactionSql,
  opts: { page: number; search: string | null },
): Promise<ConversationRow[]> {
  const search = opts.search ? `%${opts.search.replace(/[%_\\]/g, "\\$&")}%` : null;
  return tx<ConversationRow[]>`
    select s.id, w.name as site, s.created_at, s.last_active_at, s.message_count,
           (select m.content from public.chat_messages m
             where m.session_id = s.id and m.role = 'user' order by m.id limit 1) as first_question,
           exists (select 1 from public.chat_messages m
                    where m.session_id = s.id and m.intent = 'lead_created') as has_lead,
           (select count(*)::int from public.unanswered_questions u where u.session_id = s.id) as gaps
    from public.chat_sessions s
    join public.websites w on w.id = s.website_id
    where s.message_count > 0
      and (${search}::text is null or exists (
            select 1 from public.chat_messages m where m.session_id = s.id and m.content ilike ${search}))
    order by s.last_active_at desc
    limit ${PAGE_SIZE + 1} offset ${(opts.page - 1) * PAGE_SIZE}`;
}

export interface MessageRow {
  id: bigint;
  role: "user" | "assistant" | "system_notice";
  content: string;
  intent: string | null;
  route_level: number | null;
  model_id: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  latency_ms: number | null;
  created_at: Date;
}

export async function getConversation(tx: TransactionSql, sessionId: string) {
  const [session] = await tx<
    { id: string; site: string; created_at: Date; last_active_at: Date; message_count: number }[]
  >`
    select s.id, w.name as site, s.created_at, s.last_active_at, s.message_count
    from public.chat_sessions s join public.websites w on w.id = s.website_id where s.id = ${sessionId}`;
  if (!session) return null;
  const messages = await tx<MessageRow[]>`
    select id, role, content, intent, route_level, model_id, input_tokens, output_tokens, latency_ms, created_at
    from public.chat_messages where session_id = ${sessionId} order by id`;
  const gaps = await tx<{ message_id: bigint | null; reason: string; status: string }[]>`
    select message_id, reason, status from public.unanswered_questions where session_id = ${sessionId}`;
  return { session, messages, gaps };
}

// ---- Knowledge gaps (unanswered questions) ------------------------------------------------

export interface GapRow {
  id: string;
  question: string;
  reason: string;
  status: "open" | "resolved" | "ignored";
  resolution_note: string | null;
  created_at: Date;
  session_id: string | null;
  site: string | null;
}

export async function listGaps(
  tx: TransactionSql,
  opts: { status: "open" | "resolved" | "ignored"; reason: string | null; page: number },
): Promise<GapRow[]> {
  return tx<GapRow[]>`
    select u.id, u.question, u.reason, u.status, u.resolution_note, u.created_at, u.session_id, w.name as site
    from public.unanswered_questions u left join public.websites w on w.id = u.website_id
    where u.status = ${opts.status} and (${opts.reason}::text is null or u.reason = ${opts.reason})
    order by u.created_at desc
    limit ${PAGE_SIZE + 1} offset ${(opts.page - 1) * PAGE_SIZE}`;
}

export async function updateGap(
  tx: TransactionSql,
  id: string,
  status: "open" | "resolved" | "ignored",
  note: string | null,
) {
  await tx`
    update public.unanswered_questions set status = ${status}, resolution_note = ${note}
    where id = ${id}`;
}

// ---- Leads ---------------------------------------------------------------------------------

export const LEAD_STATUSES = [
  "new",
  "contacted",
  "interested",
  "site_visit_requested",
  "follow_up_required",
  "converted",
  "closed",
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const VISIT_STATUSES = [
  "requested",
  "contacted",
  "scheduled",
  "completed",
  "cancelled",
] as const;

export interface LeadRow {
  id: string;
  name: string;
  mobile_e164: string;
  email: string | null;
  status: LeadStatus;
  project: string | null;
  site: string;
  created_at: Date;
  visit_requested: boolean;
  requirements: string | null;
}

export async function listLeads(
  tx: TransactionSql,
  opts: { status: LeadStatus | null; page: number },
): Promise<LeadRow[]> {
  return tx<LeadRow[]>`
    select l.id, l.name, l.mobile_e164, l.email, l.status::text as status, p.slug as project,
           w.name as site, l.created_at, l.requirements,
           exists (select 1 from public.site_visit_requests v where v.lead_id = l.id) as visit_requested
    from public.leads l
    join public.websites w on w.id = l.website_id
    left join public.projects p on p.id = l.preferred_project_id
    where (${opts.status}::text is null or l.status::text = ${opts.status})
    order by l.created_at desc
    limit ${PAGE_SIZE + 1} offset ${(opts.page - 1) * PAGE_SIZE}`;
}

export async function getLead(tx: TransactionSql, id: string) {
  const [lead] = await tx<
    (LeadRow & {
      session_id: string | null;
      consent_text_version: string;
      consent_at: Date;
      source_page_url: string | null;
      updated_at: Date;
    })[]
  >`
    select l.id, l.name, l.mobile_e164, l.email, l.status::text as status, p.slug as project,
           w.name as site, l.created_at, l.updated_at, l.requirements, l.session_id,
           l.consent_text_version, l.consent_at, l.source_page_url,
           exists (select 1 from public.site_visit_requests v where v.lead_id = l.id) as visit_requested
    from public.leads l
    join public.websites w on w.id = l.website_id
    left join public.projects p on p.id = l.preferred_project_id
    where l.id = ${id}`;
  if (!lead) return null;
  const [visits, notes] = await Promise.all([
    tx<
      {
        id: string;
        project: string | null;
        preferred_date: string | null;
        preferred_time_slot: string | null;
        status: string;
        created_at: Date;
      }[]
    >`
      select v.id, p.slug as project, v.preferred_date::text, v.preferred_time_slot, v.status, v.created_at
      from public.site_visit_requests v left join public.projects p on p.id = v.project_id
      where v.lead_id = ${id} order by v.created_at`,
    tx<{ id: string; note: string; created_at: Date; author: string | null }[]>`
      select n.id, n.note, n.created_at, ap.display_name as author
      from public.lead_notes n left join public.admin_profiles ap on ap.user_id = n.author_id
      where n.lead_id = ${id} order by n.created_at`,
  ]);
  return { lead, visits, notes };
}

export async function updateLeadStatus(tx: TransactionSql, id: string, status: LeadStatus) {
  await tx`update public.leads set status = ${status} where id = ${id}`;
}

export async function addLeadNote(tx: TransactionSql, id: string, authorId: string, note: string) {
  await tx`insert into public.lead_notes (lead_id, author_id, note) values (${id}, ${authorId}, ${note})`;
}

export async function updateVisitStatus(tx: TransactionSql, visitId: string, status: string) {
  await tx`update public.site_visit_requests set status = ${status} where id = ${visitId}`;
}

// ---- Usage & pricing -------------------------------------------------------------------------

export interface UsageDay {
  day: string;
  model_id: string;
  purpose: string;
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  reasoning_tokens: number;
  cost_usd: number | null;
  unpriced: number;
  errors: number;
  avg_latency_ms: number | null;
}

export async function usageByDay(tx: TransactionSql, days: number): Promise<UsageDay[]> {
  const rows = await tx<(Omit<UsageDay, "cost_usd"> & { cost_usd: string | null })[]>`
    select to_char((created_at at time zone 'Asia/Kolkata')::date, 'YYYY-MM-DD') as day, model_id, purpose,
           count(*)::int as calls,
           coalesce(sum(input_tokens), 0)::int as input_tokens,
           coalesce(sum(output_tokens), 0)::int as output_tokens,
           coalesce(sum(cached_input_tokens), 0)::int as cached_tokens,
           coalesce(sum(reasoning_tokens), 0)::int as reasoning_tokens,
           sum(estimated_cost_usd) as cost_usd,
           count(*) filter (where estimated_cost_usd is null)::int as unpriced,
           count(*) filter (where status <> 'success')::int as errors,
           avg(latency_ms) filter (where purpose like 'chat%')::int as avg_latency_ms
    from public.ai_usage_logs
    where created_at >= now() - make_interval(days => ${days})
    group by 1, 2, 3
    order by 1 desc, 2, 3`;
  return rows.map((r) => ({ ...r, cost_usd: r.cost_usd === null ? null : Number(r.cost_usd) }));
}

export interface RouteMix {
  route_level: number | null;
  n: number;
}

export async function routeMix(tx: TransactionSql, since: Date): Promise<RouteMix[]> {
  return tx<RouteMix[]>`
    select route_level, count(*)::int as n from public.chat_messages
    where role = 'assistant' and created_at >= ${since}
    group by 1 order by 1`;
}

export interface PriceRow {
  id: string;
  provider: string;
  model_id: string;
  input_usd_per_million: string;
  output_usd_per_million: string;
  cached_input_usd_per_million: string | null;
  effective_from: string;
  source_url: string | null;
}

export async function listPrices(tx: TransactionSql): Promise<PriceRow[]> {
  return tx<PriceRow[]>`
    select id, provider, model_id, input_usd_per_million::text, output_usd_per_million::text,
           cached_input_usd_per_million::text, effective_from::text, source_url
    from public.ai_pricing_versions order by provider, model_id, effective_from desc`;
}

export async function addPrice(
  tx: TransactionSql,
  p: {
    provider: string;
    modelId: string;
    input: number;
    output: number;
    cached: number | null;
    effectiveFrom: string;
    sourceUrl: string | null;
  },
) {
  await tx`
    insert into public.ai_pricing_versions
      (provider, model_id, input_usd_per_million, output_usd_per_million, cached_input_usd_per_million, effective_from, source_url)
    values (${p.provider}, ${p.modelId}, ${p.input}, ${p.output}, ${p.cached}, ${p.effectiveFrom}, ${p.sourceUrl})
    on conflict (provider, model_id, effective_from) do update
      set input_usd_per_million = excluded.input_usd_per_million,
          output_usd_per_million = excluded.output_usd_per_million,
          cached_input_usd_per_million = excluded.cached_input_usd_per_million,
          source_url = excluded.source_url`;
}

/** Backfill cost estimates for calls logged before a price was entered. */
export async function backfillCosts(tx: TransactionSql): Promise<number> {
  const [row] = await tx<{ n: number }[]>`select public.admin_backfill_usage_costs() as n`;
  return Number(row?.n ?? 0);
}

// ---- Team --------------------------------------------------------------------------------

export async function listAdmins(tx: TransactionSql) {
  return tx<
    { user_id: string; display_name: string; role: string; is_active: boolean; created_at: Date }[]
  >`
    select user_id, display_name, role::text as role, is_active, created_at
    from public.admin_profiles order by is_active desc, display_name`;
}

export async function updateAdmin(
  tx: TransactionSql,
  userId: string,
  role: string,
  active: boolean,
) {
  await tx`update public.admin_profiles set role = ${role}, is_active = ${active} where user_id = ${userId}`;
}
