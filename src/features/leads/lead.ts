/**
 * Lead + site-visit requests submitted from the chat widget. The chatbot runtime can insert
 * leads but never read them back (RLS); staff work with them in the admin panel.
 * A site visit is only ever a REQUEST (ADR 0007): staff confirm the time with the customer.
 */
import { z } from "zod";

import type { TransactionSql } from "@/lib/db/connect";

import { LEAD_CONSENT } from "./consent";

export { LEAD_CONSENT };

/** Indian mobile numbers in any common format -> E.164 (+91XXXXXXXXXX), or null. */
export function normalizeIndianMobile(input: string): string | null {
  let digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : null;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const leadRequestSchema = z
  .object({
    site: z.string().min(1).max(64),
    idempotencyKey: z.string().min(16).max(64),
    name: z.string().trim().min(1).max(120),
    mobile: z.string().trim().min(1).max(20),
    email: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.email().optional()),
    projectSlug: z
      .string()
      .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      .nullish(),
    wantsSiteVisit: z.boolean().default(false),
    preferredDate: isoDate.nullish(),
    preferredTimeSlot: z.enum(["morning", "afternoon", "evening", "flexible"]).nullish(),
    message: z.string().trim().max(1000).optional(),
    consent: z.literal(true),
    pageUrl: z.url().max(2000).nullish(),
  })
  .strict();

export type LeadRequest = z.infer<typeof leadRequestSchema>;

/** Dates must be from today up to 90 days ahead (Indian calendar). */
export function isReasonableVisitDate(date: string, now = new Date()): boolean {
  const ist = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const max = new Date(now.getTime() + 330 * 60_000 + 90 * 86_400_000).toISOString().slice(0, 10);
  return date >= ist && date <= max;
}

export async function saveLead(
  tx: TransactionSql,
  args: { request: LeadRequest; mobileE164: string; websiteId: string; sessionId: string },
): Promise<{ leadId: string; duplicate: boolean }> {
  const r = args.request;
  const [project] = r.projectSlug
    ? await tx<{ id: string }[]>`select id from public.projects where slug = ${r.projectSlug}`
    : [];
  const requirements = r.message ?? null;
  const inserted = await tx<{ id: string }[]>`
    insert into public.leads
      (website_id, session_id, idempotency_key, name, mobile_e164, email, preferred_project_id,
       requirements, consent_to_contact, consent_text_version, source_page_url,
       status)
    values
      (${args.websiteId}, ${args.sessionId}, ${r.idempotencyKey}, ${r.name}, ${args.mobileE164},
       ${r.email ?? null}, ${project?.id ?? null}, ${requirements}, true, ${LEAD_CONSENT.version},
       ${r.pageUrl ?? null}, 'new')
    on conflict (idempotency_key) do nothing
    returning id`;
  if (inserted.length === 0) {
    const [existing] = await tx<{ id: string }[]>`
      select id from public.leads where idempotency_key = ${r.idempotencyKey}`;
    return { leadId: existing!.id, duplicate: true };
  }
  const leadId = inserted[0]!.id;
  if (r.wantsSiteVisit) {
    await tx`
      insert into public.site_visit_requests (lead_id, project_id, preferred_date, preferred_time_slot, status)
      values (${leadId}, ${project?.id ?? null}, ${r.preferredDate ?? null}, ${r.preferredTimeSlot ?? "flexible"}, 'requested')`;
  }
  // A note in the conversation (no personal data) so staff can see where the lead came from.
  await tx`
    insert into public.chat_messages (session_id, role, content, intent)
    values (${args.sessionId}, 'system_notice',
            ${r.wantsSiteVisit ? "Customer requested a site visit (lead created)." : "Customer requested a call back (lead created)."},
            'lead_created')`;
  return { leadId, duplicate: false };
}
