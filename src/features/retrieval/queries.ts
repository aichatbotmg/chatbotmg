/**
 * Predefined, parameterised retrieval queries. The model never writes SQL.
 * All queries run as `chatbot_runtime`, so RLS already limits them to published knowledge
 * (and hides preliminary knowledge unless enabled). `ACTIVE_VERSIONS` additionally prefers the
 * approved tier over the preliminary tier for each scope.
 */
import type { TransactionSql } from "@/lib/db/connect";
import { toPgVector } from "@/lib/ai/embeddings";
import { normalizeText } from "@/features/knowledge/normalize";

export interface ResolvedProject {
  id: string;
  slug: string;
  matchedAlias: string;
  score: number;
}

export interface ProjectFacts {
  id: string;
  slug: string;
  tier: "preliminary" | "approved";
  name: string;
  category: string | null;
  propertyTypes: string[];
  status: string;
  summary: string | null;
  address: string | null;
  city: string | null;
  rera: { number: string | null; status: string };
  verification: string;
  locality: string | null;
  district: string | null;
  totalArea: { value: number; unit: string } | null;
  totalUnits: number | null;
  constructionStatus: string | null;
  possession: string | null;
  parentSlug: string | null;
  units: {
    label: string;
    category: string;
    bedrooms: number | null;
    areas: Record<string, number | null>;
    areaUnit: string | null;
  }[];
  amenities: { name: string; kind: string; status: string }[];
  connectivity: {
    place: string;
    type: string;
    distanceKm: number | null;
    method: string;
    verification: string;
  }[];
  links: { type: string; label: string; url: string }[];
  pricing: {
    unit: string | null;
    min: number | null;
    max: number | null;
    basis: string;
    effectiveFrom: string;
    validUntil: string | null;
    verification: string;
    isCurrent: boolean;
  }[];
  availability: {
    unit: string | null;
    availability: string;
    unitsAvailable: number | null;
    asOf: string;
    isCurrent: boolean;
    verification: string;
  }[];
}

export interface CompanyFacts {
  tier: "preliminary" | "approved";
  name: string;
  summary: string | null;
  foundedYear: number | null;
  headquarters: string | null;
  website: string | null;
  phone: string | null;
  email: string | null;
  links: { type: string; label: string; url: string }[];
}

export interface RetrievedChunk {
  id: string;
  content: string;
  projectSlug: string | null;
  tier: "preliminary" | "approved";
  score: number;
}

const ACTIVE_VERSIONS = (tx: TransactionSql) => tx`
  select distinct on (scope_type, project_id) id, scope_type, project_id, tier
  from public.knowledge_versions
  where status = 'published'
  order by scope_type, project_id, (tier = 'approved') desc`;

/** Find projects mentioned in a message: exact alias phrase first, then fuzzy (trigram) match. */
export async function resolveProjects(
  tx: TransactionSql,
  message: string,
): Promise<ResolvedProject[]> {
  const q = normalizeText(message);
  if (!q) return [];
  const rows = await tx<
    { id: string; slug: string; alias_normalized: string; exact: boolean; score: number }[]
  >`
    select p.id, p.slug, a.alias_normalized,
           (' ' || ${q} || ' ') like ('% ' || a.alias_normalized || ' %') as exact,
           extensions.word_similarity(a.alias_normalized, ${q}) as score
    from public.project_aliases a
    join public.projects p on p.id = a.project_id
    where (' ' || ${q} || ' ') like ('% ' || a.alias_normalized || ' %')
       or extensions.word_similarity(a.alias_normalized, ${q}) >= 0.6
    order by exact desc, length(a.alias_normalized) desc, score desc`;
  const best = new Map<string, ResolvedProject>();
  const anyExact = rows.some((r) => r.exact);
  for (const r of rows) {
    if (best.has(r.id)) continue;
    // Once a project is named exactly, only a very close fuzzy match may add another one
    // ("Suncity Anantam" must not also pull in "Suncity Extension").
    if (anyExact && !r.exact && Number(r.score) < 0.8) continue;
    // A longer exact alias ("suncity extension") wins over a shorter one it contains ("suncity").
    const shadowed = [...best.values()].some(
      (b) => b.score >= 1 && b.matchedAlias.includes(r.alias_normalized) && r.exact,
    );
    if (shadowed) continue;
    best.set(r.id, {
      id: r.id,
      slug: r.slug,
      matchedAlias: r.alias_normalized,
      score: r.exact ? 1 : Number(r.score),
    });
  }
  return [...best.values()].slice(0, 4);
}

export async function listProjects(
  tx: TransactionSql,
): Promise<{ slug: string; name: string; city: string | null; category: string | null }[]> {
  return tx<{ slug: string; name: string; city: string | null; category: string | null }[]>`
    with active as (${ACTIVE_VERSIONS(tx)})
    select p.slug, pp.official_name as name, pp.city, pp.category::text as category
    from active a
    join public.project_profiles pp on pp.knowledge_version_id = a.id
    join public.projects p on p.id = pp.project_id
    where a.scope_type = 'project'
    order by pp.city, pp.official_name`;
}

export async function getProjectFacts(
  tx: TransactionSql,
  projectIds: readonly string[],
): Promise<ProjectFacts[]> {
  if (projectIds.length === 0) return [];
  const profiles = await tx<
    {
      version_id: string;
      id: string;
      slug: string;
      tier: "preliminary" | "approved";
      name: string;
      category: string | null;
      property_types: string[];
      status: string;
      summary: string | null;
      address: string | null;
      city: string | null;
      rera_number: string | null;
      rera_status: string;
      verification: string;
      parent_slug: string | null;
      locality: string | null;
      district: string | null;
      total_area: string | null;
      total_area_unit: string | null;
      total_units: number | null;
      construction_status: string | null;
      possession: string | null;
    }[]
  >`
    with active as (${ACTIVE_VERSIONS(tx)})
    select a.id as version_id, p.id, p.slug, a.tier, pp.official_name as name, pp.category::text as category,
           pp.property_types, pp.status::text as status, pp.summary_md as summary, pp.address, pp.city,
           pp.rera_registration_number as rera_number, pp.rera_verification_status::text as rera_status,
           pp.verification_status::text as verification, parent.slug as parent_slug,
           pp.location_text as locality, pp.district, pp.total_area::text as total_area, pp.total_area_unit,
           pp.total_units, pp.construction_status_text as construction_status, pp.possession_info as possession
    from active a
    join public.project_profiles pp on pp.knowledge_version_id = a.id
    join public.projects p on p.id = pp.project_id
    left join public.projects parent on parent.id = p.parent_project_id
    where a.scope_type = 'project' and p.id = any(${projectIds as string[]})`;

  const result: ProjectFacts[] = [];
  for (const pr of profiles) {
    const v = pr.version_id;
    const [units, amenities, connectivity, links, pricing, availability] = await Promise.all([
      tx<
        {
          label: string;
          category: string;
          bedrooms: number | null;
          plot_area: string | null;
          construction_area: string | null;
          carpet_area: string | null;
          built_up_area: string | null;
          super_built_up_area: string | null;
          area_unit: string | null;
        }[]
      >`
        select label, unit_category as category, bedrooms, plot_area, construction_area, carpet_area,
               built_up_area, super_built_up_area, area_unit
        from public.project_unit_types where knowledge_version_id = ${v} order by bedrooms nulls first, label`,
      tx<{ name: string; kind: string; status: string }[]>`
        select name, kind, status::text as status from public.project_amenities where knowledge_version_id = ${v} order by kind, name`,
      tx<
        {
          place: string;
          type: string;
          distance_km: string | null;
          method: string;
          verification: string;
        }[]
      >`
        select place_name as place, place_type as type, distance_km, measurement_method as method,
               verification_status::text as verification
        from public.project_connectivity where knowledge_version_id = ${v} order by distance_km nulls last`,
      tx<{ type: string; label: string; url: string }[]>`
        select link_type as type, label, url from public.project_links where knowledge_version_id = ${v} order by link_type, label`,
      tx<
        {
          unit: string | null;
          min: string | null;
          max: string | null;
          basis: string;
          effective_from: string;
          valid_until: string | null;
          verification: string;
          is_current: boolean;
        }[]
      >`
        select u.label as unit, pr.price_min_inr as min, pr.price_max_inr as max, pr.price_basis as basis,
               pr.effective_from::text, pr.valid_until::text, pr.verification_status::text as verification,
               (pr.effective_from <= current_date and (pr.valid_until is null or pr.valid_until >= current_date)) as is_current
        from public.project_pricing pr left join public.project_unit_types u on u.id = pr.unit_type_id
        where pr.knowledge_version_id = ${v}`,
      tx<
        {
          unit: string | null;
          availability: string;
          units_available: number | null;
          as_of: string;
          is_current: boolean;
          verification: string;
        }[]
      >`
        select u.label as unit, av.availability, av.units_available, av.as_of::text,
               (av.valid_until is null or av.valid_until > now()) as is_current,
               av.verification_status::text as verification
        from public.project_availability av left join public.project_unit_types u on u.id = av.unit_type_id
        where av.knowledge_version_id = ${v}`,
    ]);
    const num = (x: string | null) => (x === null ? null : Number(x));
    result.push({
      id: pr.id,
      slug: pr.slug,
      tier: pr.tier,
      name: pr.name,
      category: pr.category,
      propertyTypes: pr.property_types,
      status: pr.status,
      summary: pr.summary,
      address: pr.address,
      city: pr.city,
      rera: { number: pr.rera_number, status: pr.rera_status },
      verification: pr.verification,
      parentSlug: pr.parent_slug,
      locality: pr.locality,
      district: pr.district,
      totalArea:
        pr.total_area !== null && pr.total_area_unit
          ? { value: Number(pr.total_area), unit: pr.total_area_unit }
          : null,
      totalUnits: pr.total_units,
      constructionStatus: pr.construction_status,
      possession: pr.possession,
      units: units.map((u) => ({
        label: u.label,
        category: u.category,
        bedrooms: u.bedrooms,
        areaUnit: u.area_unit,
        areas: {
          plot: num(u.plot_area),
          construction: num(u.construction_area),
          carpet: num(u.carpet_area),
          builtUp: num(u.built_up_area),
          superBuiltUp: num(u.super_built_up_area),
        },
      })),
      amenities,
      connectivity: connectivity.map((c) => ({
        place: c.place,
        type: c.type,
        distanceKm: num(c.distance_km),
        method: c.method,
        verification: c.verification,
      })),
      links,
      pricing: pricing.map((r) => ({
        unit: r.unit,
        min: num(r.min),
        max: num(r.max),
        basis: r.basis,
        effectiveFrom: r.effective_from,
        validUntil: r.valid_until,
        verification: r.verification,
        isCurrent: r.is_current,
      })),
      availability: availability.map((r) => ({
        unit: r.unit,
        availability: r.availability,
        unitsAvailable: r.units_available,
        asOf: r.as_of,
        isCurrent: r.is_current,
        verification: r.verification,
      })),
    });
  }
  return result;
}

export async function getCompanyFacts(tx: TransactionSql): Promise<CompanyFacts | null> {
  const [row] = await tx<
    {
      version_id: string;
      tier: "preliminary" | "approved";
      name: string;
      summary: string | null;
      founded_year: number | null;
      hq: string | null;
      website: string | null;
      phone: string | null;
      email: string | null;
    }[]
  >`
    with active as (${ACTIVE_VERSIONS(tx)})
    select a.id as version_id, a.tier, cp.display_name as name, cp.summary_md as summary, cp.founded_year,
           cp.headquarters_address as hq, cp.website_url as website, cp.phone, cp.email
    from active a join public.company_profile cp on cp.knowledge_version_id = a.id
    where a.scope_type = 'company'`;
  if (!row) return null;
  const links = await tx<{ type: string; label: string; url: string }[]>`
    select link_type as type, label, url from public.project_links
    where knowledge_version_id = ${row.version_id} order by link_type, label`;
  return {
    tier: row.tier,
    name: row.name,
    summary: row.summary,
    foundedYear: row.founded_year,
    headquarters: row.hq,
    website: row.website,
    phone: row.phone,
    email: row.email,
    links,
  };
}

/** Keyword query for the 'simple' FTS config: OR of sanitised tokens (>= 2 chars). */
export function toOrTsQuery(text: string): string | null {
  const tokens = [
    ...new Set(
      normalizeText(text)
        .split(" ")
        .filter((t) => t.length >= 2),
    ),
  ].slice(0, 16);
  return tokens.length ? tokens.map((t) => `'${t.replace(/'/g, "")}'`).join(" | ") : null;
}

/**
 * Hybrid search: vector (cosine) and keyword (FTS) candidate lists fused with Reciprocal Rank
 * Fusion (k = 60). Restricted to the given projects plus company-level chunks when projects
 * are known.
 */
export async function hybridSearch(
  tx: TransactionSql,
  args: {
    text: string;
    vector: number[];
    embeddingModel: string;
    projectIds: readonly string[];
    limit: number;
  },
): Promise<RetrievedChunk[]> {
  const tsq = toOrTsQuery(args.text);
  const restrict = args.projectIds.length > 0;
  const rows = await tx<
    {
      id: string;
      content: string;
      slug: string | null;
      tier: "preliminary" | "approved";
      score: number;
    }[]
  >`
    with active as (${ACTIVE_VERSIONS(tx)}),
    cand as (
      select c.id, c.content, c.project_id, c.embedding, c.embedding_model, c.fts, a.tier
      from public.knowledge_chunks c join active a on a.id = c.knowledge_version_id
      where not ${restrict} or c.project_id is null or c.project_id = any(${args.projectIds as string[]})
    ),
    vec as (
      select id, row_number() over (order by embedding operator(extensions.<=>) ${toPgVector(args.vector)}::text::extensions.vector) as r
      from cand where embedding is not null and embedding_model = ${args.embeddingModel}
      order by embedding operator(extensions.<=>) ${toPgVector(args.vector)}::text::extensions.vector limit 20
    ),
    kw as (
      select id, row_number() over (order by ts_rank(fts, q) desc) as r
      from cand, to_tsquery('simple', ${tsq ?? ""}) q
      where ${tsq !== null} and fts @@ q
      order by ts_rank(fts, q) desc limit 20
    )
    select cand.id, cand.content, p.slug, cand.tier,
           (coalesce(1.0 / (60 + vec.r), 0) + coalesce(1.0 / (60 + kw.r), 0))::float8 as score
    from cand
    left join vec on vec.id = cand.id
    left join kw on kw.id = cand.id
    left join public.projects p on p.id = cand.project_id
    where vec.id is not null or kw.id is not null
    order by score desc
    limit ${args.limit}`;
  return rows.map((r) => ({
    id: r.id,
    content: r.content,
    projectSlug: r.slug,
    tier: r.tier,
    score: Number(r.score),
  }));
}

export interface MatchedFaq {
  question: string;
  answer: string;
  projectSlug: string | null;
  tier: "preliminary" | "approved";
  /** Best of whole-question and contained-phrase similarity (for ranking). */
  score: number;
  /** Whole-question similarity (for answering directly from the FAQ). */
  similarity: number;
}

/**
 * Admin-written FAQs that resemble the question (trigram similarity). Restricted to the given
 * projects plus company-wide FAQs when projects are known.
 */
export async function searchFaqs(
  tx: TransactionSql,
  question: string,
  projectIds: readonly string[],
  limit = 3,
): Promise<MatchedFaq[]> {
  const q = normalizeText(question);
  if (!q) return [];
  const restrict = projectIds.length > 0;
  const rows = await tx<
    {
      question: string;
      answer: string;
      slug: string | null;
      tier: "preliminary" | "approved";
      score: number;
      similarity: number;
    }[]
  >`
    with active as (${ACTIVE_VERSIONS(tx)})
    select f.question, f.answer_md as answer, p.slug, a.tier,
           greatest(extensions.similarity(f.question_normalized, ${q}),
                    extensions.word_similarity(${q}, f.question_normalized))::float8 as score,
           extensions.similarity(f.question_normalized, ${q})::float8 as similarity
    from public.faqs f
    join active a on a.id = f.knowledge_version_id
    left join public.projects p on p.id = f.project_id
    where (not ${restrict} or f.project_id is null or f.project_id = any(${projectIds as string[]}))
      and greatest(extensions.similarity(f.question_normalized, ${q}),
                   extensions.word_similarity(${q}, f.question_normalized)) >= 0.45
    order by score desc
    limit ${limit}`;
  return rows.map((r) => ({
    question: r.question,
    answer: r.answer,
    projectSlug: r.slug,
    tier: r.tier,
    score: Number(r.score),
    similarity: Number(r.similarity),
  }));
}
