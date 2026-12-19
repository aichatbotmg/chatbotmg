/**
 * Knowledge management for the admin panel (runs as the signed-in admin; RLS + the
 * immutability triggers of migration 0004 still apply).
 *
 * Model: an admin never edits published knowledge. "Edit" opens a DRAFT of the approved tier,
 * copied from what the chatbot currently uses; the draft is edited freely, then published in
 * one transaction (publish_knowledge_version), which supersedes the previous version. Any
 * older version can be restored by opening a draft from it.
 */
import { createHash } from "node:crypto";

import { chunkMarkdown } from "@/features/knowledge/chunking";
import { detectLanguage, normalizeText } from "@/features/knowledge/normalize";
import { embedTexts, toPgVector } from "@/lib/ai/embeddings";
import type { AiModels } from "@/lib/ai/types";
import type { TransactionSql } from "@/lib/db/connect";

import { tablesFor, type RowValues, type TableDef } from "./knowledge-tables";

export type ScopeType = "company" | "project";

export interface ScopeRef {
  type: ScopeType;
  projectId: string | null;
  slug: string;
}

export interface VersionInfo {
  id: string;
  scopeType: ScopeType;
  projectId: string | null;
  tier: "preliminary" | "approved";
  number: number;
  status: "draft" | "in_review" | "published" | "superseded" | "rejected";
  notes: string | null;
  createdAt: Date;
  publishedAt: Date | null;
}

export interface ScopeSummary {
  ref: ScopeRef;
  name: string;
  archived: boolean;
  parentSlug: string | null;
  /** What the chatbot uses (approved preferred). */
  live: VersionInfo | null;
  liveApproved: VersionInfo | null;
  livePreliminary: VersionInfo | null;
  openDraft: VersionInfo | null;
}

const OPEN = new Set(["draft", "in_review"]);
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function toVersion(r: {
  id: string;
  scope_type: ScopeType;
  project_id: string | null;
  tier: "preliminary" | "approved";
  version_number: number;
  status: VersionInfo["status"];
  notes: string | null;
  created_at: Date;
  published_at: Date | null;
}): VersionInfo {
  return {
    id: r.id,
    scopeType: r.scope_type,
    projectId: r.project_id,
    tier: r.tier,
    number: r.version_number,
    status: r.status,
    notes: r.notes,
    createdAt: r.created_at,
    publishedAt: r.published_at,
  };
}

export async function listVersions(tx: TransactionSql, ref?: ScopeRef): Promise<VersionInfo[]> {
  const rows = await tx<Parameters<typeof toVersion>[0][]>`
    select id, scope_type, project_id, tier, version_number, status::text as status, notes,
           created_at, published_at
    from public.knowledge_versions
    where scope_type in ('company', 'project')
      and (${ref ? ref.type : null}::text is null
           or (scope_type = ${ref?.type ?? "company"} and project_id is not distinct from ${ref?.projectId ?? null}::uuid))
    order by created_at desc`;
  return rows.map(toVersion);
}

function summarise(ref: ScopeRef, versions: VersionInfo[]) {
  const mine = versions.filter((v) => v.scopeType === ref.type && v.projectId === ref.projectId);
  const liveApproved = mine.find((v) => v.status === "published" && v.tier === "approved") ?? null;
  const livePreliminary =
    mine.find((v) => v.status === "published" && v.tier === "preliminary") ?? null;
  return {
    liveApproved,
    livePreliminary,
    live: liveApproved ?? livePreliminary,
    openDraft: mine.find((v) => OPEN.has(v.status) && v.tier === "approved") ?? null,
  };
}

export async function listScopes(tx: TransactionSql): Promise<ScopeSummary[]> {
  const [versions, projects, names, company] = await Promise.all([
    listVersions(tx),
    tx<{ id: string; slug: string; is_archived: boolean; parent_slug: string | null }[]>`
      select p.id, p.slug, p.is_archived, parent.slug as parent_slug
      from public.projects p left join public.projects parent on parent.id = p.parent_project_id
      order by p.slug`,
    tx<{ project_id: string; official_name: string }[]>`
      select distinct on (pp.project_id) pp.project_id, pp.official_name
      from public.project_profiles pp join public.knowledge_versions kv on kv.id = pp.knowledge_version_id
      order by pp.project_id, (kv.status = 'published') desc, (kv.tier = 'approved') desc, kv.created_at desc`,
    tx<{ display_name: string }[]>`
      select cp.display_name from public.company_profile cp
      join public.knowledge_versions kv on kv.id = cp.knowledge_version_id
      order by (kv.status = 'published') desc, (kv.tier = 'approved') desc, kv.created_at desc limit 1`,
  ]);
  const nameOf = new Map(names.map((n) => [n.project_id, n.official_name]));
  const companyRef: ScopeRef = { type: "company", projectId: null, slug: "company" };
  return [
    {
      ref: companyRef,
      name: company[0]?.display_name ?? "Company",
      archived: false,
      parentSlug: null,
      ...summarise(companyRef, versions),
    },
    ...projects.map((p) => {
      const ref: ScopeRef = { type: "project", projectId: p.id, slug: p.slug };
      return {
        ref,
        name: nameOf.get(p.id) ?? p.slug,
        archived: p.is_archived,
        parentSlug: p.parent_slug,
        ...summarise(ref, versions),
      };
    }),
  ];
}

export async function resolveScope(tx: TransactionSql, scope: string): Promise<ScopeRef | null> {
  if (scope === "company") return { type: "company", projectId: null, slug: "company" };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(scope)) return null;
  const [p] = await tx<{ id: string }[]>`select id from public.projects where slug = ${scope}`;
  return p ? { type: "project", projectId: p.id, slug: scope } : null;
}

export type Row = Record<string, unknown> & { id: string };

/** All editable rows of a version, keyed by table key. */
export async function loadVersionRows(
  tx: TransactionSql,
  ref: ScopeRef,
  versionId: string,
): Promise<Record<string, Row[]>> {
  const out: Record<string, Row[]> = {};
  for (const def of tablesFor(ref.type)) {
    out[def.key] = await tx<Row[]>`
      select * from ${tx(`public.${def.table}`)}
      where knowledge_version_id = ${versionId}
      order by ${tx.unsafe(def.orderBy)}`;
  }
  const chunkCounts = await tx<{ document_id: string; n: number; stale: number }[]>`
    select document_id, count(*)::int as n,
           count(*) filter (where embedding is null)::int as stale
    from public.knowledge_chunks where knowledge_version_id = ${versionId} group by document_id`;
  const counts = new Map(chunkCounts.map((c) => [c.document_id, c]));
  for (const doc of out.documents ?? []) {
    doc.chunk_count = counts.get(doc.id)?.n ?? 0;
  }
  return out;
}

async function versionOf(tx: TransactionSql, versionId: string) {
  const [v] = await tx<Parameters<typeof toVersion>[0][]>`
    select id, scope_type, project_id, tier, version_number, status::text as status, notes,
           created_at, published_at
    from public.knowledge_versions where id = ${versionId}`;
  return v ? toVersion(v) : null;
}

/** Make sure a version is an editable draft of this scope (the database enforces it too). */
export async function requireDraft(
  tx: TransactionSql,
  ref: ScopeRef,
  versionId: string,
): Promise<VersionInfo> {
  const v = await versionOf(tx, versionId);
  if (!v || v.scopeType !== ref.type || v.projectId !== ref.projectId)
    throw new Error("Version not found for this project.");
  if (v.status !== "draft")
    throw new Error("Only drafts can be edited. Open a new draft to make changes.");
  return v;
}

async function columnsOf(tx: TransactionSql, table: string, exclude: string[]): Promise<string[]> {
  const rows = await tx<{ column_name: string }[]>`
    select column_name from information_schema.columns
    where table_schema = 'public' and table_name = ${table} and is_generated = 'NEVER'
    order by ordinal_position`;
  const skip = new Set(["id", "knowledge_version_id", "created_at", "updated_at", ...exclude]);
  return rows.map((r) => r.column_name).filter((c) => !skip.has(c));
}

/** Copy every row of `source` into the (draft) version `target`, remapping internal links. */
async function copyVersionRows(tx: TransactionSql, source: string, target: string) {
  const simple = [
    "company_profile",
    "project_profiles",
    "project_amenities",
    "project_connectivity",
    "project_links",
    "faqs",
  ];
  for (const table of simple) {
    const cols = await columnsOf(tx, table, []);
    await tx`
      insert into ${tx(`public.${table}`)} (knowledge_version_id, ${tx(cols)})
      select ${target}, ${tx(cols)} from ${tx(`public.${table}`)} where knowledge_version_id = ${source}`;
  }

  // Unit types get new ids; pricing/availability rows are re-pointed at the copies.
  const unitCols = await columnsOf(tx, "project_unit_types", []);
  const units = await tx<{ id: string }[]>`
    select id from public.project_unit_types where knowledge_version_id = ${source}`;
  const unitMap: Record<string, string> = {};
  for (const u of units) {
    const [row] = await tx<{ id: string }[]>`
      insert into public.project_unit_types (knowledge_version_id, ${tx(unitCols)})
      select ${target}, ${tx(unitCols)} from public.project_unit_types where id = ${u.id}
      returning id`;
    unitMap[u.id] = row!.id;
  }
  for (const table of ["project_pricing", "project_availability"]) {
    const cols = await columnsOf(tx, table, []);
    await tx`
      insert into ${tx(`public.${table}`)} (knowledge_version_id, ${tx(cols)})
      select ${target}, ${tx(cols)} from ${tx(`public.${table}`)} where knowledge_version_id = ${source}`;
    await tx`
      update ${tx(`public.${table}`)}
      set unit_type_id = (${tx.json(unitMap)}::jsonb ->> unit_type_id::text)::uuid
      where knowledge_version_id = ${target} and unit_type_id is not null`;
  }

  // Documents and their (already embedded) chunks: no AI cost to copy.
  const docCols = await columnsOf(tx, "knowledge_documents", []);
  const chunkCols = await columnsOf(tx, "knowledge_chunks", ["document_id"]);
  const docs = await tx<{ id: string }[]>`
    select id from public.knowledge_documents where knowledge_version_id = ${source}`;
  for (const d of docs) {
    const [row] = await tx<{ id: string }[]>`
      insert into public.knowledge_documents (knowledge_version_id, ${tx(docCols)})
      select ${target}, ${tx(docCols)} from public.knowledge_documents where id = ${d.id}
      returning id`;
    await tx`
      insert into public.knowledge_chunks (document_id, knowledge_version_id, ${tx(chunkCols)})
      select ${row!.id}, ${target}, ${tx(chunkCols)} from public.knowledge_chunks where document_id = ${d.id}`;
  }
}

/**
 * Open (or return the already open) approved-tier draft for a scope, copied from `fromVersionId`
 * or, by default, from what the chatbot currently uses.
 */
export async function startDraft(
  tx: TransactionSql,
  ref: ScopeRef,
  userId: string,
  fromVersionId?: string,
): Promise<string> {
  const versions = await listVersions(tx, ref);
  const open = versions.find((v) => OPEN.has(v.status) && v.tier === "approved");
  if (open && !fromVersionId) return open.id;
  if (open) throw new Error("A draft is already open. Publish or discard it first.");

  const source = fromVersionId
    ? versions.find((v) => v.id === fromVersionId)
    : (versions.find((v) => v.status === "published" && v.tier === "approved") ??
      versions.find((v) => v.status === "published"));
  if (fromVersionId && !source) throw new Error("Version not found.");

  const number =
    Math.max(0, ...versions.filter((v) => v.tier === "approved").map((v) => v.number)) + 1;
  const note = source ? `Draft from ${source.tier} v${source.number}` : "New draft";
  const [row] = await tx<{ id: string }[]>`
    insert into public.knowledge_versions (scope_type, project_id, version_number, tier, status, notes, created_by)
    values (${ref.type}, ${ref.projectId}, ${number}, 'approved', 'draft', ${note}, ${userId})
    returning id`;
  if (source) await copyVersionRows(tx, source.id, row!.id);
  return row!.id;
}

export async function discardDraft(tx: TransactionSql, ref: ScopeRef, versionId: string) {
  const v = await versionOf(tx, versionId);
  if (!v || v.scopeType !== ref.type || v.projectId !== ref.projectId || !OPEN.has(v.status))
    throw new Error("Only an open draft can be discarded.");
  await tx`delete from public.knowledge_versions where id = ${versionId}`;
}

function extraColumns(def: TableDef, ref: ScopeRef, values: RowValues): RowValues {
  const extra: RowValues = {};
  const projectScoped = [
    "project_profiles",
    "project_unit_types",
    "project_pricing",
    "project_availability",
    "project_amenities",
    "project_connectivity",
  ];
  if (projectScoped.includes(def.table)) extra.project_id = ref.projectId;
  if (["project_links", "faqs", "knowledge_documents"].includes(def.table))
    extra.project_id = ref.projectId;
  if (def.table === "faqs")
    extra.question_normalized = normalizeText(String(values.question ?? ""));
  if ("verification_status" in values) {
    extra.verified_at = values.verification_status === "verified" ? new Date().toISOString() : null;
  }
  return extra;
}

/** Insert or update one row of a draft (not documents: see saveDocument). */
export async function saveRow(
  tx: TransactionSql,
  ref: ScopeRef,
  def: TableDef,
  versionId: string,
  rowId: string | null,
  values: RowValues,
): Promise<void> {
  await requireDraft(tx, ref, versionId);
  if (def.table === "knowledge_documents") throw new Error("Use saveDocument for documents.");
  const data = { ...values, ...extraColumns(def, ref, values) };
  for (const f of def.fields) {
    if (f.type === "unit_ref" && data[f.name]) {
      const [u] = await tx<{ id: string }[]>`
        select id from public.project_unit_types
        where id = ${String(data[f.name])} and knowledge_version_id = ${versionId}`;
      if (!u) throw new Error("The selected unit type is not part of this draft.");
    }
  }
  const cols = Object.keys(data);
  if (def.single) {
    const [existing] = await tx<{ id: string }[]>`
      select id from ${tx(`public.${def.table}`)} where knowledge_version_id = ${versionId}`;
    rowId = existing?.id ?? null;
  }
  if (rowId) {
    const updated = await tx`
      update ${tx(`public.${def.table}`)} set ${tx(data as Record<string, unknown>, cols)}
      where id = ${rowId} and knowledge_version_id = ${versionId}`;
    if (updated.count === 0) throw new Error("Row not found in this draft.");
  } else {
    await tx`
      insert into ${tx(`public.${def.table}`)} ${tx({ ...data, knowledge_version_id: versionId } as Record<string, unknown>)}`;
  }
}

export async function deleteRow(
  tx: TransactionSql,
  ref: ScopeRef,
  def: TableDef,
  versionId: string,
  rowId: string,
) {
  await requireDraft(tx, ref, versionId);
  if (def.single) throw new Error("The main details cannot be deleted.");
  await tx`
    delete from ${tx(`public.${def.table}`)} where id = ${rowId} and knowledge_version_id = ${versionId}`;
}

/** Save a Markdown document and (re)build its searchable, embedded passages. */
export async function saveDocument(
  tx: TransactionSql,
  models: AiModels,
  ref: ScopeRef,
  versionId: string,
  docId: string | null,
  values: RowValues,
): Promise<void> {
  await requireDraft(tx, ref, versionId);
  const title = String(values.title);
  const content = String(values.content_md);
  const language = (values.language as string | null) ?? detectLanguage(content);
  const docType = String(values.doc_type);
  const hash = sha256(content);

  let id = docId;
  if (id) {
    const updated = await tx<{ id: string }[]>`
      update public.knowledge_documents
      set title = ${title}, doc_type = ${docType}, language = ${language}, content_md = ${content},
          content_sha256 = ${hash}
      where id = ${id} and knowledge_version_id = ${versionId}
      returning id`;
    if (updated.length === 0) throw new Error("Document not found in this draft.");
    await tx`delete from public.knowledge_chunks where document_id = ${id}`;
  } else {
    const [row] = await tx<{ id: string }[]>`
      insert into public.knowledge_documents
        (knowledge_version_id, project_id, doc_type, title, language, content_md, content_sha256)
      values (${versionId}, ${ref.projectId}, ${docType}, ${title}, ${language}, ${content}, ${hash})
      returning id`;
    id = row!.id;
  }

  const chunks = chunkMarkdown(content, title);
  if (chunks.length === 0) return;
  const { vectors } = await embedTexts(
    models,
    chunks.map((c) => c.content),
    "document",
  );
  for (const chunk of chunks) {
    await tx`
      insert into public.knowledge_chunks
        (document_id, knowledge_version_id, project_id, chunk_index, heading_path, content,
         token_count, language, embedding, embedding_model)
      values (${id}, ${versionId}, ${ref.projectId}, ${chunk.index}, ${chunk.headingPath},
              ${chunk.content}, ${chunk.tokenCount}, ${detectLanguage(chunk.content)},
              ${toPgVector(vectors[chunk.index]!)}::text::extensions.vector, ${models.embedding.id})`;
  }
}

export async function deleteDocument(
  tx: TransactionSql,
  ref: ScopeRef,
  versionId: string,
  docId: string,
) {
  await requireDraft(tx, ref, versionId);
  await tx`delete from public.knowledge_documents where id = ${docId} and knowledge_version_id = ${versionId}`;
}

/** Re-embed passages made with another embedding model (e.g. copied from an older version). */
async function refreshEmbeddings(tx: TransactionSql, models: AiModels, versionId: string) {
  const stale = await tx<{ id: string; content: string }[]>`
    select id, content from public.knowledge_chunks
    where knowledge_version_id = ${versionId}
      and (embedding is null or embedding_model is distinct from ${models.embedding.id})`;
  for (let i = 0; i < stale.length; i += 50) {
    const batch = stale.slice(i, i + 50);
    const { vectors } = await embedTexts(
      models,
      batch.map((c) => c.content),
      "document",
    );
    for (const [j, c] of batch.entries()) {
      await tx`
        update public.knowledge_chunks
        set embedding = ${toPgVector(vectors[j]!)}::text::extensions.vector, embedding_model = ${models.embedding.id}
        where id = ${c.id}`;
    }
  }
  return stale.length;
}

/** Validate and publish a draft: the chatbot switches to it immediately and atomically. */
export async function publishDraft(
  tx: TransactionSql,
  models: AiModels,
  ref: ScopeRef,
  versionId: string,
): Promise<{ reembedded: number }> {
  const v = await versionOf(tx, versionId);
  if (!v || v.scopeType !== ref.type || v.projectId !== ref.projectId || !OPEN.has(v.status))
    throw new Error("Only an open draft can be published.");
  const profileTable = ref.type === "company" ? "company_profile" : "project_profiles";
  const [profile] = await tx<{ n: number }[]>`
    select count(*)::int as n from ${tx(`public.${profileTable}`)} where knowledge_version_id = ${versionId}`;
  if (!profile?.n)
    throw new Error(`Fill in the ${ref.type === "company" ? "company" : "project"} details first.`);
  let reembedded = 0;
  if (v.status === "draft") {
    reembedded = await refreshEmbeddings(tx, models, versionId);
    await tx`update public.knowledge_versions set status = 'in_review' where id = ${versionId}`;
  }
  await tx`select public.publish_knowledge_version(${versionId})`;
  return { reembedded };
}

export async function createProject(
  tx: TransactionSql,
  userId: string,
  input: { slug: string; name: string; parentSlug: string | null },
): Promise<void> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(input.slug))
    throw new Error(
      "Short id must use lowercase letters, numbers and dashes (e.g. suncity-phase-2).",
    );
  const [exists] = await tx<
    { id: string }[]
  >`select id from public.projects where slug = ${input.slug}`;
  if (exists) throw new Error("A project with this id already exists.");
  const [project] = await tx<{ id: string }[]>`
    insert into public.projects (slug, parent_project_id)
    values (${input.slug}, (select id from public.projects where slug = ${input.parentSlug ?? ""}))
    returning id`;
  const ref: ScopeRef = { type: "project", projectId: project!.id, slug: input.slug };
  for (const alias of new Set([input.name, input.slug.replace(/-/g, " ")])) {
    await addAlias(tx, ref, alias, "alias");
  }
  const versionId = await startDraft(tx, ref, userId);
  await tx`
    insert into public.project_profiles (knowledge_version_id, project_id, official_name, verification_status)
    values (${versionId}, ${project!.id}, ${input.name}, 'verified')`;
}

export async function setArchived(tx: TransactionSql, ref: ScopeRef, archived: boolean) {
  if (ref.type !== "project") throw new Error("Only projects can be archived.");
  await tx`update public.projects set is_archived = ${archived} where id = ${ref.projectId}`;
}

export async function listAliases(tx: TransactionSql, ref: ScopeRef) {
  if (ref.type !== "project") return [];
  return tx<{ id: string; alias: string; kind: string }[]>`
    select id, alias, kind from public.project_aliases where project_id = ${ref.projectId} order by alias`;
}

export async function addAlias(
  tx: TransactionSql,
  ref: ScopeRef,
  alias: string,
  kind: "alias" | "misspelling" | "abbreviation" | "transliteration",
) {
  const normalized = normalizeText(alias);
  if (!normalized || normalized.length < 2) throw new Error("Alias is too short.");
  await tx`
    insert into public.project_aliases (project_id, alias, alias_normalized, kind)
    values (${ref.projectId}, ${alias.trim()}, ${normalized}, ${kind})
    on conflict (project_id, alias_normalized) do nothing`;
}

export async function deleteAlias(tx: TransactionSql, ref: ScopeRef, aliasId: string) {
  await tx`delete from public.project_aliases where id = ${aliasId} and project_id = ${ref.projectId}`;
}
