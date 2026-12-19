/**
 * Deterministic rendering of structured facts into the knowledge block given to the model
 * and into Level 0 replies. Critical facts always carry their verification state, so the model
 * cannot present unverified, conflicting or stale data as confirmed.
 */
import type {
  CompanyFacts,
  MatchedFaq,
  ProjectFacts,
  RetrievedChunk,
} from "@/features/retrieval/queries";

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

function flag(status: string): string {
  return status === "verified" ? "" : ` [${status.toUpperCase()}]`;
}

export function formatProjectFacts(p: ProjectFacts): string {
  const lines: string[] = [];
  lines.push(
    `## PROJECT: ${p.name} (id: ${p.slug}; knowledge tier: ${p.tier}${flag(p.verification)})`,
  );
  if (p.parentSlug) lines.push(`- Part of: ${p.parentSlug}`);
  lines.push(`- Category: ${p.category ?? "not stated"}`);
  lines.push(
    `- Property types: ${p.propertyTypes.length ? p.propertyTypes.join(", ") : "not stated"}`,
  );
  lines.push(`- Project status: ${p.status === "unknown" ? "not stated" : p.status}`);
  lines.push(
    `- Location: ${[p.locality, p.address, p.city, p.district].filter(Boolean).join(", ") || "not stated"}`,
  );
  if (p.totalArea) lines.push(`- Total project area: ${p.totalArea.value} ${p.totalArea.unit}`);
  if (p.totalUnits) lines.push(`- Total units: ${p.totalUnits}`);
  if (p.constructionStatus) lines.push(`- Construction status: ${p.constructionStatus}`);
  lines.push(
    `- Possession: ${p.possession ?? "NO APPROVED POSSESSION INFORMATION. Never state or estimate a date; offer the sales team."}`,
  );
  if (p.summary) lines.push(`- Summary: ${p.summary}`);
  lines.push(
    `- RERA registration: ${p.rera.number ?? "not available"}${p.rera.number ? flag(p.rera.status) : ""}` +
      (p.rera.status === "conflicting"
        ? " (do not quote; this number conflicts with another project)"
        : ""),
  );
  if (p.units.length) {
    lines.push("- Configurations:");
    for (const u of p.units) {
      const areas = Object.entries(u.areas)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => `${k} area ${v} ${u.areaUnit}`);
      lines.push(
        `  - ${u.label}${areas.length ? `: ${areas.join(", ")}` : " (sizes not published)"}`,
      );
    }
  } else {
    lines.push("- Configurations: not published");
  }
  const amen = p.amenities.filter((a) => a.kind === "amenity");
  const infra = p.amenities.filter((a) => a.kind === "infrastructure");
  lines.push(
    `- Amenities: ${amen.length ? amen.map((a) => `${a.name} (${a.status})`).join("; ") : "not published"}`,
  );
  if (infra.length)
    lines.push(`- Infrastructure: ${infra.map((a) => `${a.name} (${a.status})`).join("; ")}`);
  lines.push(
    `- Connectivity: ${
      p.connectivity.length
        ? p.connectivity
            .map(
              (c) =>
                `${c.place} (${c.type}${c.distanceKm !== null ? `, ${c.distanceKm} km by ${c.method}` : ""})${flag(c.verification)}`,
            )
            .join("; ")
        : "no verified distances published"
    }`,
  );
  const prices = p.pricing.filter((x) => x.isCurrent && x.verification === "verified");
  lines.push(
    `- Pricing: ${
      prices.length
        ? prices
            .map(
              (x) =>
                `${x.unit ?? "all units"}: ₹${x.min !== null ? inr.format(x.min) : "?"}${x.max !== null ? `–₹${inr.format(x.max)}` : ""} (${x.basis}, effective ${x.effectiveFrom}${x.validUntil ? ` to ${x.validUntil}` : ""})`,
            )
            .join("; ")
        : "NO APPROVED CURRENT PRICING. Never state or estimate a price; offer the sales team."
    }`,
  );
  const avail = p.availability.filter((x) => x.isCurrent && x.verification === "verified");
  lines.push(
    `- Availability: ${
      avail.length
        ? avail
            .map((x) => `${x.unit ?? "all units"}: ${x.availability} (as of ${x.asOf})`)
            .join("; ")
        : "NO VERIFIED CURRENT AVAILABILITY. Never claim units are available; offer the sales team."
    }`,
  );
  if (p.links.length) {
    lines.push("- Official links:");
    for (const l of p.links) lines.push(`  - ${l.label} (${l.type}): ${l.url}`);
  }
  return lines.join("\n");
}

export function formatCompanyFacts(c: CompanyFacts): string {
  const lines = [
    `## COMPANY: ${c.name} (knowledge tier: ${c.tier})`,
    c.summary ? `- Summary: ${c.summary}` : "",
    c.foundedYear ? `- Founded: ${c.foundedYear}` : "",
    c.headquarters ? `- Head office: ${c.headquarters}` : "",
    c.phone ? `- Phone: ${c.phone}` : "",
    c.email ? `- Email: ${c.email}` : "",
    c.website ? `- Website: ${c.website}` : "",
  ];
  if (c.links.length) {
    lines.push("- Official links:");
    for (const l of c.links) lines.push(`  - ${l.label} (${l.type}): ${l.url}`);
  }
  return lines.filter(Boolean).join("\n");
}

export function formatChunks(chunks: readonly RetrievedChunk[]): string {
  return chunks
    .map(
      (c, i) =>
        `### Excerpt ${i + 1} (${c.projectSlug ?? "company"}, tier: ${c.tier})\n${c.content}`,
    )
    .join("\n\n");
}

export function formatProjectList(
  projects: { name: string; city: string | null; category: string | null }[],
): string {
  return (
    "## ALL PUBLISHED PROJECTS\n" +
    projects
      .map(
        (p) =>
          `- ${p.name} (${[p.city, p.category].filter(Boolean).join(", ") || "details not stated"})`,
      )
      .join("\n")
  );
}

export function formatFaqs(faqs: readonly MatchedFaq[]): string {
  return faqs
    .map(
      (f) => `### Q: ${f.question} (${f.projectSlug ?? "company"}, tier: ${f.tier})\n${f.answer}`,
    )
    .join("\n\n");
}
