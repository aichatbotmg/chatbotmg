import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import {
  addAliasAction,
  archiveProjectAction,
  deleteAliasAction,
  deleteRowAction,
  discardDraftAction,
  publishDraftAction,
  saveRowAction,
  startDraftAction,
} from "../../../actions";
import { ConfirmButton } from "@/components/admin/confirm-button";
import { Fields, cellText } from "@/components/admin/fields";
import {
  Badge,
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
import { requireAdmin } from "@/features/admin/auth";
import {
  listAliases,
  listScopes,
  listVersions,
  loadVersionRows,
  resolveScope,
  type Row,
  type ScopeRef,
  type VersionInfo,
} from "@/features/admin/knowledge";
import { tablesFor, type TableDef } from "@/features/admin/knowledge-tables";
import { withAdminUser } from "@/lib/db/admin";

export const metadata = { title: "Edit knowledge" };

export default function ScopePage(props: PageProps<"/admin/knowledge/[scope]">) {
  return (
    <Suspense fallback={<Loading />}>
      <ScopeEditor {...props} />
    </Suspense>
  );
}

const STATUS_TONE = {
  draft: "amber",
  in_review: "blue",
  published: "green",
  superseded: "gray",
  rejected: "red",
} as const;

async function ScopeEditor({ params, searchParams }: PageProps<"/admin/knowledge/[scope]">) {
  const admin = await requireAdmin("knowledge");
  const [{ scope }, sp] = await Promise.all([params, searchParams]);
  const { ok, error } = readParams(sp);
  const back = `/admin/knowledge/${scope}`;

  const data = await withAdminUser(admin.id, async (tx) => {
    const ref = await resolveScope(tx, scope);
    if (!ref) return null;
    const [versions, summary, aliases] = await Promise.all([
      listVersions(tx, ref),
      listScopes(tx).then((all) => all.find((s) => s.ref.slug === ref.slug)!),
      listAliases(tx, ref),
    ]);
    const working = summary.openDraft ?? summary.live;
    const rows = working ? await loadVersionRows(tx, ref, working.id) : {};
    return { ref, versions, summary, aliases, working, rows };
  });
  if (!data) notFound();
  const { ref, versions, summary, aliases, working, rows } = data;
  const draft = summary.openDraft;
  const editable = draft?.status === "draft";
  const units = (rows.units ?? []).map((u) => ({ id: u.id, label: String(u.label) }));
  const unitNames = new Map(units.map((u) => [u.id, u.label]));
  const hidden = (
    <>
      <input type="hidden" name="scope" value={ref.slug} />
      <input type="hidden" name="back" value={back} />
    </>
  );

  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/knowledge" className={btn.link}>
          ← All knowledge
        </Link>
      </p>
      <PageHeader
        title={summary.name}
        description={
          <>
            {ref.type === "company" ? "Company-wide knowledge" : `Project id: ${ref.slug}`} ·
            Chatbot uses:{" "}
            {summary.liveApproved
              ? `approved v${summary.liveApproved.number}`
              : summary.livePreliminary
                ? `preliminary v${summary.livePreliminary.number} (website-derived, development only)`
                : "nothing published yet"}
            {summary.archived ? " · HIDDEN from the chatbot" : ""}
          </>
        }
        actions={
          draft ? (
            <>
              <form action={publishDraftAction}>
                {hidden}
                <input type="hidden" name="versionId" value={draft.id} />
                <ConfirmButton
                  className={btn.primary}
                  message="Publish this draft? The chatbot will use it immediately."
                  pendingText="Publishing…"
                >
                  Publish v{draft.number}
                </ConfirmButton>
              </form>
              <form action={discardDraftAction}>
                {hidden}
                <input type="hidden" name="versionId" value={draft.id} />
                <ConfirmButton className={btn.danger} message="Discard all changes in this draft?">
                  Discard draft
                </ConfirmButton>
              </form>
            </>
          ) : (
            <form action={startDraftAction}>
              {hidden}
              <ConfirmButton className={btn.primary} pendingText="Opening…">
                Edit (open a draft)
              </ConfirmButton>
            </form>
          )
        }
      />
      <Flash ok={ok} error={error} />

      {draft ? (
        <div className="mb-4 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {draft.status === "draft" ? (
            <>
              You are editing <b>draft v{draft.number}</b> ({draft.notes ?? "new"}). Customers keep
              seeing the published version until you press <b>Publish</b>.
            </>
          ) : (
            <>
              <b>v{draft.number}</b> was imported from files and is ready for review. Check it and
              press <b>Publish</b>, or discard it.
            </>
          )}
        </div>
      ) : working ? (
        <div className="mb-4 rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-700">
          Showing the published {working.tier} version v{working.number} (read only). Press{" "}
          <b>Edit</b> to change it.
        </div>
      ) : null}

      {!working ? (
        <Card>
          <Empty>Nothing yet. Press “Edit” to start.</Empty>
        </Card>
      ) : (
        <div className="space-y-6">
          {tablesFor(ref.type).map((def) =>
            def.single ? (
              <SingleSection
                key={def.key}
                def={def}
                row={rows[def.key]?.[0] ?? null}
                editable={editable}
                versionId={working.id}
                hidden={hidden}
              />
            ) : (
              <ListSection
                key={def.key}
                def={def}
                rows={rows[def.key] ?? []}
                editable={editable}
                versionId={working.id}
                hidden={hidden}
                units={units}
                unitNames={unitNames}
              />
            ),
          )}
        </div>
      )}

      {ref.type === "project" ? (
        <Card
          className="mt-6"
          title="Alternative names & spellings"
          description="Help the chatbot recognise this project (e.g. 'Sun City', 'MSC', Hindi spelling). Takes effect immediately."
        >
          <ul className="mb-3 flex flex-wrap gap-2">
            {aliases.map((a) => (
              <li
                key={a.id}
                className="flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs"
              >
                {a.alias} <span className="text-gray-500">({a.kind})</span>
                <form action={deleteAliasAction}>
                  {hidden}
                  <input type="hidden" name="aliasId" value={a.id} />
                  <button
                    type="submit"
                    className="ml-1 text-gray-500 hover:text-red-700"
                    aria-label={`Remove ${a.alias}`}
                  >
                    ×
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <form action={addAliasAction} className="flex flex-wrap gap-2">
            {hidden}
            <input
              name="alias"
              required
              maxLength={120}
              placeholder="New name or spelling"
              className={`${input} max-w-xs`}
            />
            <select name="kind" className={`${input} max-w-[10rem]`} defaultValue="alias">
              <option value="alias">alias</option>
              <option value="misspelling">misspelling</option>
              <option value="abbreviation">abbreviation</option>
              <option value="transliteration">transliteration</option>
            </select>
            <button type="submit" className={btn.secondary}>
              Add
            </button>
          </form>
        </Card>
      ) : null}

      <VersionHistory versions={versions} hidden={hidden} hasDraft={Boolean(draft)} />

      {ref.type === "project" ? (
        <ArchiveCard ref_={ref} archived={summary.archived} hidden={hidden} />
      ) : null}
    </>
  );
}

function SingleSection({
  def,
  row,
  editable,
  versionId,
  hidden,
}: {
  def: TableDef;
  row: Row | null;
  editable: boolean;
  versionId: string;
  hidden: React.ReactNode;
}) {
  return (
    <Card title={def.title} description={def.description}>
      {editable ? (
        <form action={saveRowAction} className="space-y-3">
          {hidden}
          <input type="hidden" name="table" value={def.key} />
          <input type="hidden" name="versionId" value={versionId} />
          <Fields fields={def.fields} row={row} />
          <ConfirmButton className={btn.primary} pendingText="Saving…">
            Save details
          </ConfirmButton>
        </form>
      ) : row ? (
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          {def.fields.map((f) => (
            <div key={f.name} className={f.width === "full" ? "sm:col-span-3" : undefined}>
              <dt className="text-xs text-gray-500">{f.label}</dt>
              <dd className="whitespace-pre-wrap text-gray-900">{cellText(f, row)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Empty>Not filled in yet.</Empty>
      )}
    </Card>
  );
}

function ListSection({
  def,
  rows,
  editable,
  versionId,
  hidden,
  units,
  unitNames,
}: {
  def: TableDef;
  rows: Row[];
  editable: boolean;
  versionId: string;
  hidden: React.ReactNode;
  units: { id: string; label: string }[];
  unitNames: Map<string, string>;
}) {
  const listFields = def.fields.filter((f) => f.list);
  const common = (
    <>
      {hidden}
      <input type="hidden" name="table" value={def.key} />
      <input type="hidden" name="versionId" value={versionId} />
    </>
  );
  return (
    <Card title={`${def.title} (${rows.length})`} description={def.description}>
      {rows.length === 0 ? (
        <Empty>None yet.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs text-gray-500">
              <tr>
                {listFields.map((f) => (
                  <th key={f.name} className="py-1 pr-3 font-medium">
                    {f.label}
                  </th>
                ))}
                {def.key === "documents" ? (
                  <th className="py-1 pr-3 font-medium">Passages</th>
                ) : null}
                {editable ? <th /> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 align-top">
              {rows.map((row) => (
                <tr key={row.id}>
                  {listFields.map((f) => (
                    <td key={f.name} className="max-w-xs py-1.5 pr-3 break-words text-gray-800">
                      {f.name === "verification_status" && row[f.name] !== "verified" ? (
                        <Badge tone="amber">{cellText(f, row)}</Badge>
                      ) : (
                        cellText(f, row, unitNames)
                      )}
                    </td>
                  ))}
                  {def.key === "documents" ? (
                    <td className="py-1.5 pr-3 text-gray-600">{String(row.chunk_count ?? 0)}</td>
                  ) : null}
                  {editable ? (
                    <td className="py-1.5 text-right whitespace-nowrap">
                      <details className="inline-block text-left">
                        <summary className={`${btn.link} cursor-pointer list-none`}>Edit</summary>
                        <div className="fixed inset-x-4 top-16 z-20 mx-auto max-h-[80vh] max-w-3xl overflow-y-auto rounded-lg border border-gray-300 bg-white p-4 shadow-xl">
                          <p className="mb-3 text-sm font-semibold">Edit · {def.title}</p>
                          <form action={saveRowAction} className="space-y-3">
                            {common}
                            <input type="hidden" name="rowId" value={row.id} />
                            <Fields fields={def.fields} row={row} unitOptions={units} />
                            <ConfirmButton className={btn.primary} pendingText="Saving…">
                              Save
                            </ConfirmButton>
                          </form>
                          <p className="mt-2 text-xs text-gray-500">Click “Edit” again to close.</p>
                        </div>
                      </details>
                      <form action={deleteRowAction} className="ml-3 inline">
                        {common}
                        <input type="hidden" name="rowId" value={row.id} />
                        <ConfirmButton
                          className="text-sm text-red-700 hover:underline"
                          message="Delete this row from the draft?"
                        >
                          Delete
                        </ConfirmButton>
                      </form>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable ? (
        <details className="mt-3 rounded-md border border-dashed border-gray-300 p-3">
          <summary className="cursor-pointer text-sm font-medium text-gray-800">+ Add</summary>
          <form action={saveRowAction} className="mt-3 space-y-3">
            {common}
            <Fields fields={def.fields} row={null} unitOptions={units} />
            <ConfirmButton className={btn.primary} pendingText="Saving…">
              Add
            </ConfirmButton>
          </form>
        </details>
      ) : null}
    </Card>
  );
}

function VersionHistory({
  versions,
  hidden,
  hasDraft,
}: {
  versions: VersionInfo[];
  hidden: React.ReactNode;
  hasDraft: boolean;
}) {
  return (
    <Card
      className="mt-6"
      title="Version history"
      description="Every published version is kept. Restore opens a draft copied from that version."
    >
      <table className="min-w-full text-sm">
        <thead className="text-left text-xs text-gray-500">
          <tr>
            <th className="py-1 pr-3 font-medium">Version</th>
            <th className="py-1 pr-3 font-medium">Status</th>
            <th className="py-1 pr-3 font-medium">Created</th>
            <th className="py-1 pr-3 font-medium">Published</th>
            <th className="py-1 pr-3 font-medium">Notes</th>
            <th />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {versions.map((v) => (
            <tr key={v.id}>
              <td className="py-1.5 pr-3">
                {v.tier} v{v.number}
              </td>
              <td className="py-1.5 pr-3">
                <Badge tone={STATUS_TONE[v.status]}>{v.status.replace("_", " ")}</Badge>
              </td>
              <td className="py-1.5 pr-3 text-xs text-gray-600">{formatDate(v.createdAt)}</td>
              <td className="py-1.5 pr-3 text-xs text-gray-600">{formatDate(v.publishedAt)}</td>
              <td className="py-1.5 pr-3 text-xs text-gray-600">{v.notes}</td>
              <td className="py-1.5 text-right">
                {!hasDraft && (v.status === "published" || v.status === "superseded") ? (
                  <form action={startDraftAction}>
                    {hidden}
                    <input type="hidden" name="fromVersionId" value={v.id} />
                    <ConfirmButton
                      className={btn.link}
                      message={`Open a draft copied from ${v.tier} v${v.number}?`}
                    >
                      Restore
                    </ConfirmButton>
                  </form>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function ArchiveCard({
  ref_,
  archived,
  hidden,
}: {
  ref_: ScopeRef;
  archived: boolean;
  hidden: React.ReactNode;
}) {
  return (
    <Card className="mt-6" title={archived ? "Hidden project" : "Hide project"}>
      <form action={archiveProjectAction} className="flex flex-wrap items-center gap-3">
        {hidden}
        <input type="hidden" name="archived" value={archived ? "false" : "true"} />
        <p className="text-sm text-gray-600">
          {archived
            ? `The chatbot currently ignores ${ref_.slug}.`
            : "Hide a sold-out or discontinued project from the chatbot without deleting its history."}
        </p>
        <ConfirmButton
          className={archived ? btn.secondary : btn.danger}
          message={
            archived
              ? "Show this project in the chatbot again?"
              : "Hide this project from the chatbot?"
          }
        >
          {archived ? "Show again" : "Hide from chatbot"}
        </ConfirmButton>
      </form>
    </Card>
  );
}
