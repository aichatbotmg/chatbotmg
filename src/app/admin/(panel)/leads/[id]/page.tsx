import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  addLeadNoteAction,
  updateLeadStatusAction,
  updateVisitStatusAction,
} from "../../../actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import {
  Card,
  Empty,
  Flash,
  Loading,
  PageHeader,
  btn,
  formatDate,
  input,
  readParams,
} from "@/components/admin/ui";
import { canAccess, requireAdmin } from "@/features/admin/auth";
import { getLead, LEAD_STATUSES, VISIT_STATUSES } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Lead" };

export default function LeadPage(props: PageProps<"/admin/leads/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Lead {...props} />
    </Suspense>
  );
}

async function Lead({ params, searchParams }: PageProps<"/admin/leads/[id]">) {
  const admin = await requireAdmin("leads");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { ok, error } = readParams(sp);
  const data = await withAdminUser(admin.id, (tx) => getLead(tx, id));
  if (!data) notFound();
  const { lead, visits, notes } = data;
  const back = `/admin/leads/${id}`;
  const whatsapp = `https://wa.me/${lead.mobile_e164.replace("+", "")}`;

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/leads" className={btn.link}>
          ← Leads
        </Link>
      </p>
      <PageHeader
        title={lead.name}
        description={`Received ${formatDate(lead.created_at)} via ${lead.site}`}
        actions={
          <>
            <a href={`tel:${lead.mobile_e164}`} className={btn.primary}>
              Call {lead.mobile_e164}
            </a>
            <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={btn.secondary}>
              WhatsApp
            </a>
          </>
        }
      />
      <Flash ok={ok} error={error} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Request">
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-gray-500">Project of interest</dt>
                <dd>{lead.project ?? "Not specified"}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Email</dt>
                <dd>{lead.email ?? "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-gray-500">Message</dt>
                <dd className="whitespace-pre-wrap">{lead.requirements ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Consent</dt>
                <dd>
                  {lead.consent_text_version} · {formatDate(lead.consent_at)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Page</dt>
                <dd className="break-all">{lead.source_page_url ?? "—"}</dd>
              </div>
            </dl>
            {lead.session_id && canAccess(admin.role, "conversations") ? (
              <Link
                href={`/admin/conversations/${lead.session_id}`}
                className={`${btn.link} mt-3 inline-block`}
              >
                View the chat conversation →
              </Link>
            ) : null}
          </Card>

          <Card title="Site visit requests">
            {visits.length === 0 ? (
              <Empty>No site visit requested.</Empty>
            ) : (
              <ul className="divide-y divide-gray-100">
                {visits.map((v) => (
                  <li
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                  >
                    <span>
                      {v.project ?? "Project not specified"} · {v.preferred_date ?? "any date"} ·{" "}
                      {v.preferred_time_slot ?? "flexible"}
                    </span>
                    <form action={updateVisitStatusAction} className="flex items-center gap-2">
                      <input type="hidden" name="visitId" value={v.id} />
                      <input type="hidden" name="back" value={back} />
                      <select name="status" defaultValue={v.status} className={`${input} w-36`}>
                        {VISIT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                      <ConfirmButton className={btn.secondary}>Update</ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Notes">
            {notes.length === 0 ? (
              <Empty>No notes yet.</Empty>
            ) : (
              <ul className="mb-3 space-y-2">
                {notes.map((n) => (
                  <li key={n.id} className="rounded-md bg-gray-50 px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap">{n.note}</p>
                    <p className="mt-1 text-xs text-gray-500">
                      {n.author ?? "—"} · {formatDate(n.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <form action={addLeadNoteAction} className="space-y-2">
              <input type="hidden" name="id" value={lead.id} />
              <input type="hidden" name="back" value={back} />
              <textarea
                name="note"
                rows={3}
                maxLength={4000}
                required
                placeholder="Call summary, next step…"
                className={input}
              />
              <ConfirmButton className={btn.primary}>Add note</ConfirmButton>
            </form>
          </Card>
        </div>

        <Card title="Status">
          <form action={updateLeadStatusAction} className="space-y-3">
            <input type="hidden" name="id" value={lead.id} />
            <input type="hidden" name="back" value={back} />
            <select name="status" defaultValue={lead.status} className={input}>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace(/_/g, " ")}
                </option>
              ))}
            </select>
            <ConfirmButton className={btn.primary}>Update status</ConfirmButton>
          </form>
          <p className="mt-3 text-xs text-gray-500">Last updated {formatDate(lead.updated_at)}</p>
        </Card>
      </div>
    </>
  );
}
