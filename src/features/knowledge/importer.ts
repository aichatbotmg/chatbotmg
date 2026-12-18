/**
 * Knowledge importer: knowledge-base/<tier>/ files -> PostgreSQL knowledge versions.
 *
 * - One knowledge version per scope (company, each project) and tier.
 * - Idempotent: a scope whose files (and embedding model) are unchanged is skipped, using a
 *   SHA-256 fingerprint stored on the version.
 * - Each scope is imported in its own transaction: draft -> rows -> chunks + embeddings ->
 *   in_review -> (optionally) published. A failure leaves the previous version untouched.
 * - Preliminary versions can be auto-published by the local owner connection; approved versions
 *   are left `in_review` for a signed-in administrator to publish (migration 0007).
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { embedTexts, toPgVector } from "@/lib/ai/embeddings";
import type { AiModels } from "@/lib/ai/types";
import type { Sql, TransactionSql } from "@/lib/db/connect";

import { chunkMarkdown } from "./chunking";
import { parseCsvRecords } from "./csv";
import {
  amenitiesFileSchema,
  availabilityCsvRowSchema,
  companyDetailsFileSchema,
  connectivityFileSchema,
  contactInformationFileSchema,
  faqsFileSchema,
  infrastructureFileSchema,
  linksFileSchema,
  pricingCsvRowSchema,
  projectFileSchema,
  unitTypesFileSchema,
} from "./file-schemas";
import { detectLanguage, normalizeText } from "./normalize";
import { validateKnowledgeBase } from "./validate";

export type KnowledgeTier = "preliminary" | "approved";

export interface ImportOptions {
  /** knowledge-base root (contains preliminary/ and approved/) */
  root: string;
  tier: KnowledgeTier;
  publish: boolean;
  models: AiModels;
  log?: (message: string) => void;
}

export interface ScopeResult {
  scope: string;
  status: "imported" | "unchanged" | "empty";
  version?: number;
  chunks?: number;
  published?: boolean;
}

interface MarkdownDoc {
  file: string;
  title: string;
  docType: "description" | "policy" | "sales_process" | "support" | "other";
  content: string;
  sourceUrl: string | null;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

function readJson<T>(
  dir: string,
  name: string,
  schema: { parse: (v: unknown) => T },
): T | undefined {
  const file = join(dir, name);
  return existsSync(file) ? schema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
}

function fingerprint(dir: string, extra: string): string {
  const hash = createHash("sha256").update(extra);
  const walk = (d: string, prefix: string) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      if (name === "projects") continue; // company scope excludes project folders
      try {
        hash.update(`${prefix}${name}\n`).update(readFileSync(full));
      } catch {
        walk(full, `${prefix}${name}/`);
      }
    }
  };
  walk(dir, "");
  return hash.digest("hex");
}

function firstSourceUrl(markdown: string): string | null {
  return /Sources?:\s*(https:\/\/\S+)/.exec(markdown)?.[1] ?? null;
}

function markdownTitle(markdown: string, fallback: string): string {
  return /^#\s+(.+)$/m.exec(markdown.replace(/<!--[\s\S]*?-->/g, ""))?.[1]?.trim() ?? fallback;
}

async function upsertSource(
  tx: TransactionSql,
  url: string | null,
  title: string,
  content: string,
) {
  const [row] = await tx<{ id: string }[]>`
    insert into public.knowledge_sources (source_type, url, title, content_sha256, fetched_at)
    values (${url ? "website_page" : "import_file"}, ${url}, ${title}, ${sha256(content)}, now())
    on conflict (source_type, content_sha256) where content_sha256 is not null
    do update set title = excluded.title
    returning id`;
  return row!.id;
}

async function newVersion(
  tx: TransactionSql,
  scopeType: "company" | "project",
  projectId: string | null,
  tier: KnowledgeTier,
  contentHash: string,
): Promise<{ id: string; number: number } | null> {
  const [latest] = await tx<{ version_number: number; content_sha256: string | null }[]>`
    select version_number, content_sha256 from public.knowledge_versions
    where scope_type = ${scopeType} and project_id is not distinct from ${projectId} and tier = ${tier}
    order by version_number desc limit 1`;
  if (latest?.content_sha256 === contentHash) return null;
  const number = (latest?.version_number ?? 0) + 1;
  const [row] = await tx<{ id: string }[]>`
    insert into public.knowledge_versions (scope_type, project_id, version_number, tier, status, content_sha256, notes)
    values (${scopeType}, ${projectId}, ${number}, ${tier}, 'draft', ${contentHash},
            ${`Imported from knowledge-base/${tier} on ${new Date().toISOString()}`})
    returning id`;
  return { id: row!.id, number };
}

async function insertDocuments(
  tx: TransactionSql,
  opts: ImportOptions,
  versionId: string,
  projectId: string | null,
  docs: MarkdownDoc[],
): Promise<number> {
  let total = 0;
  for (const doc of docs) {
    const sourceId = await upsertSource(tx, doc.sourceUrl, doc.title, doc.content);
    const [row] = await tx<{ id: string }[]>`
      insert into public.knowledge_documents
        (knowledge_version_id, project_id, source_id, doc_type, title, language, content_md, content_sha256)
      values (${versionId}, ${projectId}, ${sourceId}, ${doc.docType}, ${doc.title},
              ${detectLanguage(doc.content)}, ${doc.content}, ${sha256(doc.content)})
      returning id`;
    const chunks = chunkMarkdown(doc.content, doc.title);
    const { vectors } = await embedTexts(
      opts.models,
      chunks.map((c) => c.content),
      "document",
    );
    for (const chunk of chunks) {
      await tx`
        insert into public.knowledge_chunks
          (document_id, knowledge_version_id, project_id, chunk_index, heading_path, content,
           token_count, language, embedding, embedding_model)
        values (${row!.id}, ${versionId}, ${projectId}, ${chunk.index}, ${chunk.headingPath},
                ${chunk.content}, ${chunk.tokenCount}, ${detectLanguage(chunk.content)},
                ${toPgVector(vectors[chunk.index]!)}::text::extensions.vector, ${opts.models.embedding.id})`;
    }
    total += chunks.length;
  }
  return total;
}

async function finish(
  tx: TransactionSql,
  opts: ImportOptions,
  versionId: string,
): Promise<boolean> {
  await tx`update public.knowledge_versions set status = 'in_review' where id = ${versionId}`;
  if (opts.publish && opts.tier === "preliminary") {
    await tx`select public.publish_knowledge_version(${versionId})`;
    return true;
  }
  return false;
}

function markdownDocs(
  dir: string,
  defaults: Record<string, MarkdownDoc["docType"]>,
): MarkdownDoc[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".md") && f !== "README.md")
    .sort()
    .map((file) => {
      const content = readFileSync(join(dir, file), "utf8");
      return {
        file,
        title: markdownTitle(content, file.replace(/\.md$/, "")),
        docType: defaults[file] ?? "other",
        content,
        sourceUrl: firstSourceUrl(content),
      };
    });
}

async function importCompany(sql: Sql, opts: ImportOptions, tierDir: string): Promise<ScopeResult> {
  const dir = join(tierDir, "company");
  if (!existsSync(dir)) return { scope: "company", status: "empty" };
  const details = readJson(dir, "company-details.json", companyDetailsFileSchema);
  const contacts = readJson(dir, "contact-information.json", contactInformationFileSchema);
  const links = readJson(dir, "links.json", linksFileSchema);
  const faqs = readJson(dir, "company-faqs.json", faqsFileSchema);
  const docs = [
    ...markdownDocs(dir, { "company-profile.md": "description" }),
    ...markdownDocs(join(tierDir, "sales"), {}).map((d) => ({
      ...d,
      docType: "sales_process" as const,
    })),
    ...markdownDocs(join(tierDir, "customer-support"), {}).map((d) => ({
      ...d,
      docType: "support" as const,
    })),
  ];
  const hash = fingerprint(
    tierDir,
    `company|${opts.models.embedding.id}|${opts.models.embedding.dimensions}`,
  );

  return sql.begin(async (tx) => {
    const version = await newVersion(tx, "company", null, opts.tier, hash);
    if (!version) return { scope: "company", status: "unchanged" } satisfies ScopeResult;

    if (details) {
      const c = details.company;
      const phone = contacts?.contacts.find((x) => x.type === "phone")?.value ?? null;
      const email = contacts?.contacts.find((x) => x.type === "email")?.value ?? null;
      await tx`
        insert into public.company_profile
          (knowledge_version_id, display_name, legal_name, summary_md, founded_year,
           headquarters_address, website_url, phone, email, verification_status)
        values (${version.id}, ${c.displayName}, ${c.legalName}, ${c.summary}, ${c.foundedYear},
                ${c.headquartersAddress}, ${c.websiteUrl}, ${phone}, ${email}, ${c.verificationStatus})`;
    }
    for (const link of links?.links ?? []) {
      await tx`
        insert into public.project_links (knowledge_version_id, project_id, link_type, label, url)
        values (${version.id}, null, ${link.type}, ${link.label}, ${link.url})`;
    }
    for (const faq of faqs?.faqs ?? []) {
      await tx`
        insert into public.faqs (knowledge_version_id, project_id, language, question, question_normalized, answer_md, tags)
        values (${version.id}, null, ${faq.language}, ${faq.question}, ${normalizeText(faq.question)}, ${faq.answer}, ${faq.tags})`;
    }
    // Contacts are also stored as a small document so hybrid search can find them.
    const contactDocs: MarkdownDoc[] =
      contacts && contacts.contacts.length > 0
        ? [
            {
              file: "contact-information.json",
              title: "Mahavir Group contact information",
              docType: "support",
              sourceUrl: contacts.meta.sourceUrls[0] ?? null,
              content:
                "# Mahavir Group contact information\n\n" +
                contacts.contacts.map((x) => `- ${x.label} (${x.type}): ${x.value}`).join("\n") +
                (contacts.meta.notes ? `\n\n${contacts.meta.notes}` : ""),
            },
          ]
        : [];
    const chunks = await insertDocuments(tx, opts, version.id, null, [...docs, ...contactDocs]);
    const published = await finish(tx, opts, version.id);
    return {
      scope: "company",
      status: "imported",
      version: version.number,
      chunks,
      published,
    } satisfies ScopeResult;
  });
}

async function importProject(
  sql: Sql,
  opts: ImportOptions,
  dir: string,
  slug: string,
): Promise<ScopeResult> {
  const projectFile = readJson(dir, "project.json", projectFileSchema);
  if (!projectFile) return { scope: `project:${slug}`, status: "empty" };
  const p = projectFile.project;
  const units = readJson(dir, "unit-types.json", unitTypesFileSchema);
  const amenities = readJson(dir, "amenities.json", amenitiesFileSchema);
  const infrastructure = readJson(dir, "infrastructure.json", infrastructureFileSchema);
  const connectivity = readJson(dir, "connectivity.json", connectivityFileSchema);
  const links = readJson(dir, "links.json", linksFileSchema);
  const faqs = readJson(dir, "faqs.json", faqsFileSchema);
  const csv = (name: string) =>
    existsSync(join(dir, name))
      ? parseCsvRecords(readFileSync(join(dir, name), "utf8")).records
      : [];
  const pricing = csv("pricing.csv").map((r) => pricingCsvRowSchema.parse(r));
  const availability = csv("availability.csv").map((r) => availabilityCsvRowSchema.parse(r));
  const docs = markdownDocs(dir, { "description.md": "description", "policies.md": "policy" });
  const hash = fingerprint(
    dir,
    `project:${slug}|${opts.models.embedding.id}|${opts.models.embedding.dimensions}`,
  );
  const sourceUrl = projectFile.meta.sourceUrls[0] ?? null;

  return sql.begin(async (tx) => {
    const [project] = await tx<{ id: string }[]>`
      insert into public.projects (slug) values (${slug})
      on conflict (slug) do update set slug = excluded.slug
      returning id`;
    const projectId = project!.id;
    if (p.parentSlug) {
      await tx`
        update public.projects set parent_project_id = (select id from public.projects where slug = ${p.parentSlug})
        where id = ${projectId}`;
    }
    // Aliases are identity-level: refresh them on every import.
    const aliases = new Map<string, { alias: string; kind: string }>();
    for (const [alias, kind] of [
      [p.officialName, "alias"],
      [slug.replace(/-/g, " "), "alias"],
      ...p.aliases.map((a) => [a, "alias"]),
      ...p.alternativeSpellings.map((a) => [a, "misspelling"]),
    ] as const) {
      aliases.set(normalizeText(alias), { alias, kind });
    }
    await tx`delete from public.project_aliases where project_id = ${projectId}`;
    for (const [normalized, a] of aliases) {
      await tx`
        insert into public.project_aliases (project_id, alias, alias_normalized, kind)
        values (${projectId}, ${a.alias}, ${normalized}, ${a.kind})`;
    }

    const version = await newVersion(tx, "project", projectId, opts.tier, hash);
    if (!version) return { scope: `project:${slug}`, status: "unchanged" } satisfies ScopeResult;

    const sourceId = await upsertSource(tx, sourceUrl, p.officialName, JSON.stringify(projectFile));
    const loc = p.location;
    await tx`
      insert into public.project_profiles
        (knowledge_version_id, project_id, official_name, category, property_types, status, summary_md,
         location_text, address, city, district, state, latitude, longitude, total_area, total_area_unit,
         total_units, rera_registration_number, rera_source_url, rera_verification_status,
         construction_status_text, possession_info, approvals, source_id, verification_status)
      values
        (${version.id}, ${projectId}, ${p.officialName}, ${p.category}, ${p.propertyTypes}, ${p.status},
         ${p.summary}, ${loc.locality}, ${loc.address}, ${loc.city}, ${loc.district}, ${loc.state},
         ${loc.latitude}, ${loc.longitude}, ${p.totalArea?.value ?? null}, ${p.totalArea?.unit ?? null},
         ${p.totalUnits}, ${p.legal.reraRegistrationNumber}, ${p.legal.reraSourceUrl},
         ${p.legal.reraVerificationStatus}, ${p.legal.constructionStatus}, ${p.legal.approvedPossessionInfo},
         ${tx.json(p.legal.approvals)}, ${sourceId}, ${p.verificationStatus})`;

    const unitIds = new Map<string, string>();
    for (const u of units?.unitTypes ?? []) {
      const [row] = await tx<{ id: string }[]>`
        insert into public.project_unit_types
          (knowledge_version_id, project_id, unit_category, label, bedrooms, plot_area, construction_area,
           carpet_area, built_up_area, super_built_up_area, area_unit, orientation, notes, source_id, verification_status)
        values (${version.id}, ${projectId}, ${u.category}, ${u.label}, ${u.bedrooms}, ${u.plotArea},
                ${u.constructionArea}, ${u.carpetArea}, ${u.builtUpArea}, ${u.superBuiltUpArea}, ${u.areaUnit},
                ${u.orientation}, ${u.notes}, ${sourceId}, ${u.verificationStatus})
        returning id`;
      unitIds.set(u.id, row!.id);
    }
    const unitRef = (id: string) => {
      const ref = unitIds.get(id);
      if (!ref) throw new Error(`${slug}: unknown unit_type_id '${id}' in CSV`);
      return ref;
    };
    for (const r of pricing) {
      await tx`
        insert into public.project_pricing
          (knowledge_version_id, project_id, unit_type_id, price_min_inr, price_max_inr, price_basis,
           inclusions_note, effective_from, valid_until, verification_status)
        values (${version.id}, ${projectId}, ${unitRef(r.unit_type_id)}, ${r.price_min_inr}, ${r.price_max_inr},
                ${r.price_basis}, ${r.inclusions_note}, ${r.effective_from}, ${r.valid_until}, ${r.verification_status})`;
    }
    for (const r of availability) {
      await tx`
        insert into public.project_availability
          (knowledge_version_id, project_id, unit_type_id, availability, units_available, as_of, valid_until, verification_status)
        values (${version.id}, ${projectId}, ${unitRef(r.unit_type_id)}, ${r.availability}, ${r.units_available},
                ${r.as_of}, ${r.valid_until}, ${r.verification_status})`;
    }
    for (const [kind, file] of [
      ["amenity", amenities],
      ["infrastructure", infrastructure],
    ] as const) {
      for (const a of file?.items ?? []) {
        await tx`
          insert into public.project_amenities
            (knowledge_version_id, project_id, kind, name, category, status, description, source_id)
          values (${version.id}, ${projectId}, ${kind}, ${a.name}, ${a.category}, ${a.status}, ${a.description}, ${sourceId})`;
      }
    }
    for (const c of connectivity?.places ?? []) {
      await tx`
        insert into public.project_connectivity
          (knowledge_version_id, project_id, place_name, place_type, distance_km, travel_time_minutes,
           measurement_method, source_id, verification_status)
        values (${version.id}, ${projectId}, ${c.name}, ${c.type}, ${c.distanceKm}, ${c.travelTimeMinutes},
                ${c.measurementMethod}, ${sourceId}, ${c.verificationStatus})`;
    }
    for (const link of links?.links ?? []) {
      await tx`
        insert into public.project_links (knowledge_version_id, project_id, link_type, label, url)
        values (${version.id}, ${projectId}, ${link.type}, ${link.label}, ${link.url})`;
    }
    for (const faq of faqs?.faqs ?? []) {
      await tx`
        insert into public.faqs (knowledge_version_id, project_id, language, question, question_normalized, answer_md, tags)
        values (${version.id}, ${projectId}, ${faq.language}, ${faq.question}, ${normalizeText(faq.question)},
                ${faq.answer}, ${faq.tags})`;
    }
    const chunks = await insertDocuments(
      tx,
      opts,
      version.id,
      projectId,
      docs.map((d) => ({ ...d, sourceUrl: d.sourceUrl ?? sourceUrl })),
    );
    const published = await finish(tx, opts, version.id);
    return {
      scope: `project:${slug}`,
      status: "imported",
      version: version.number,
      chunks,
      published,
    } satisfies ScopeResult;
  });
}

export async function importKnowledge(sql: Sql, opts: ImportOptions): Promise<ScopeResult[]> {
  const log = opts.log ?? (() => {});
  const tierDir = join(opts.root, opts.tier);
  if (!existsSync(tierDir)) throw new Error(`Folder not found: ${tierDir}`);

  const { issues } = validateKnowledgeBase(opts.root);
  const errors = issues.filter((i) => i.level === "error" && i.file.startsWith(`${opts.tier}/`));
  if (errors.length > 0) {
    throw new Error(
      `Knowledge files are invalid:\n${errors.map((e) => `  ${e.file}: ${e.message}`).join("\n")}`,
    );
  }

  const results: ScopeResult[] = [];
  const company = await importCompany(sql, opts, tierDir);
  log(`company: ${company.status}`);
  results.push(company);

  const projectsDir = join(tierDir, "projects");
  const slugs = existsSync(projectsDir) ? readdirSync(projectsDir).sort() : [];
  // Parents first so parent_project_id can be resolved.
  const hasParent = (slug: string) =>
    readJson(join(projectsDir, slug), "project.json", projectFileSchema)?.project.parentSlug !=
    null;
  slugs.sort((a, b) => Number(hasParent(a)) - Number(hasParent(b)));
  for (const slug of slugs) {
    const result = await importProject(sql, opts, join(projectsDir, slug), slug);
    log(
      `${result.scope}: ${result.status}${result.chunks !== undefined ? ` (${result.chunks} chunks)` : ""}`,
    );
    results.push(result);
  }
  return results;
}
