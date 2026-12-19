import { Suspense } from "react";

import { updateAdminAction } from "../../actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import {
  Badge,
  Card,
  Flash,
  Loading,
  PageHeader,
  btn,
  input,
  readParams,
} from "@/components/admin/ui";
import { requireAdmin } from "@/features/admin/auth";
import { listAdmins } from "@/features/admin/data";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Team" };

const ROLES = {
  super_admin: "Everything, incl. team and prices",
  knowledge_manager: "Knowledge, conversations, unanswered questions",
  sales: "Leads and site visits",
  analyst: "Usage, cost and unanswered questions (no customer data)",
} as const;

export default function TeamPage(props: PageProps<"/admin/team">) {
  return (
    <Suspense fallback={<Loading />}>
      <Team {...props} />
    </Suspense>
  );
}

async function Team({ searchParams }: PageProps<"/admin/team">) {
  const admin = await requireAdmin("team");
  const { ok, error } = readParams(await searchParams);
  const admins = await withAdminUser(admin.id, (tx) => listAdmins(tx));
  return (
    <>
      <PageHeader
        title="Team"
        description="Who can use this admin panel, and what each person can do."
      />
      <Flash ok={ok} error={error} />
      <Card>
        <ul className="divide-y divide-gray-100">
          {admins.map((a) => (
            <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="text-sm font-medium">
                  {a.display_name} {a.user_id === admin.id ? <Badge tone="blue">you</Badge> : null}{" "}
                  {a.is_active ? null : <Badge tone="gray">deactivated</Badge>}
                </p>
                <p className="text-xs text-gray-500">{ROLES[a.role as keyof typeof ROLES]}</p>
              </div>
              <form action={updateAdminAction} className="flex items-center gap-2">
                <input type="hidden" name="userId" value={a.user_id} />
                <input type="hidden" name="back" value="/admin/team" />
                <select name="role" defaultValue={a.role} className={`${input} w-44`}>
                  {Object.keys(ROLES).map((r) => (
                    <option key={r} value={r}>
                      {r.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
                <select
                  name="active"
                  defaultValue={String(a.is_active)}
                  className={`${input} w-32`}
                >
                  <option value="true">active</option>
                  <option value="false">deactivated</option>
                </select>
                <ConfirmButton className={btn.secondary}>Save</ConfirmButton>
              </form>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="mt-6" title="Adding a team member">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
          <li>
            In the Supabase dashboard open <b>Authentication → Users → Add user</b>, enter their
            email and a password, and tick <b>Auto confirm</b>.
          </li>
          <li>
            On the computer with this project run{" "}
            <code className="rounded bg-gray-100 px-1">
              pnpm admin:grant -- --email person@company.com --role sales --name &quot;Full
              Name&quot;
            </code>
          </li>
          <li>
            They can now sign in at <code className="rounded bg-gray-100 px-1">/admin/login</code>.
          </li>
        </ol>
      </Card>
    </>
  );
}
