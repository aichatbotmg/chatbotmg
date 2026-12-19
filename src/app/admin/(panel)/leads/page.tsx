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
  readParams,
} from "@/components/admin/ui";
import { requireAdmin } from "@/features/admin/auth";
import { LEAD_STATUSES, listLeads, PAGE_SIZE, type LeadStatus } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Leads" };

const LEAD_TONE: Record<LeadStatus, "green" | "amber" | "blue" | "gray" | "red"> = {
  new: "red",
  contacted: "blue",
  interested: "blue",
  site_visit_requested: "amber",
  follow_up_required: "amber",
  converted: "green",
  closed: "gray",
};

export default function LeadsPage(props: PageProps<"/admin/leads">) {
  return (
    <Suspense fallback={<Loading />}>
      <Leads {...props} />
    </Suspense>
  );
}

async function Leads({ searchParams }: PageProps<"/admin/leads">) {
  const admin = await requireAdmin("leads");
  const { one, page } = readParams(await searchParams);
  const s = one("status");
  const status = s && (LEAD_STATUSES as readonly string[]).includes(s) ? (s as LeadStatus) : null;
  const rows = await withAdminUser(admin.id, (tx) => listLeads(tx, { status, page }));
  const href = (p: { status?: string | null; page?: number }) => {
    const q = new URLSearchParams();
    const st = p.status === undefined ? status : p.status;
    if (st) q.set("status", st);
    if (p.page && p.page > 1) q.set("page", String(p.page));
    const str = q.toString();
    return `/admin/leads${str ? `?${str}` : ""}`;
  };
  return (
    <>
      <PageHeader
        title="Leads"
        description="Call-back and site-visit requests from the chatbot. Site visits are requests: confirm the time with the customer."
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Link href={href({ status: null })} className={status ? btn.secondary : btn.primary}>
          all
        </Link>
        {LEAD_STATUSES.map((st) => (
          <Link
            key={st}
            href={href({ status: st })}
            className={status === st ? btn.primary : btn.secondary}
          >
            {st.replace(/_/g, " ")}
          </Link>
        ))}
      </div>
      <Card>
        {rows.length === 0 ? (
          <Empty>No leads{status ? ` with status “${status.replace(/_/g, " ")}”` : " yet"}.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="text-left text-xs text-gray-500 uppercase">
                <tr>
                  <th className="py-1 pr-3">Received</th>
                  <th className="py-1 pr-3">Name</th>
                  <th className="py-1 pr-3">Mobile</th>
                  <th className="py-1 pr-3">Project</th>
                  <th className="py-1 pr-3">Status</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.slice(0, PAGE_SIZE).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 pr-3 text-xs text-gray-600">{formatDate(l.created_at)}</td>
                    <td className="py-2 pr-3 font-medium">{l.name}</td>
                    <td className="py-2 pr-3">
                      <a href={`tel:${l.mobile_e164}`} className={btn.link}>
                        {l.mobile_e164}
                      </a>
                    </td>
                    <td className="py-2 pr-3">
                      {l.project ?? "—"}{" "}
                      {l.visit_requested ? <Badge tone="amber">visit</Badge> : null}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge tone={LEAD_TONE[l.status]}>{l.status.replace(/_/g, " ")}</Badge>
                    </td>
                    <td className="py-2 text-right">
                      <Link href={`/admin/leads/${l.id}`} className={btn.secondary}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          hasMore={rows.length > PAGE_SIZE}
          makeHref={(p) => href({ page: p })}
        />
      </Card>
    </>
  );
}
