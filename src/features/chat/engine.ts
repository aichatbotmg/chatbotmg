/**
 * Prepares one chat turn: Level 0 deterministic reply, or retrieval + grounded system prompt.
 * Pure orchestration over injected dependencies so it is testable without a server.
 */
import type { TransactionSql } from "@/lib/db/connect";
import { embedTexts } from "@/lib/ai/embeddings";
import type { AiModels } from "@/lib/ai/types";
import {
  getCompanyFacts,
  getProjectFacts,
  hybridSearch,
  listProjects,
  resolveProjects,
  type ProjectFacts,
} from "@/features/retrieval/queries";
import { detectLanguage } from "@/features/knowledge/normalize";

import { formatChunks, formatCompanyFacts, formatProjectFacts, formatProjectList } from "./format";
import { buildSystemPrompt } from "./prompt";
import { classifyLevel0 } from "./router";

export interface TurnInput {
  /** Plain-text user messages, oldest first; the last one is the current question. */
  userMessages: string[];
  assistantName: string;
  siteDefaultProjectSlug: string | null;
  siteName: string;
  retrievalLimit: number;
  includesPreliminary: boolean;
}

export type PreparedTurn =
  | { kind: "direct"; text: string; intent: string; routeLevel: 0 }
  | {
      kind: "generate";
      system: string;
      routeLevel: 2 | 3;
      projectSlugs: string[];
      chunkCount: number;
      embeddingTokens: number;
    };

const RESPECT = {
  en: "Please keep the conversation respectful. I'm happy to help with Mahavir Group and its projects.",
  hinglish:
    "Kripya baatcheet shishtachar se karein. Main Mahavir Group ke projects mein aapki madad kar sakta hoon.",
  hi: "कृपया बातचीत शालीनता से करें। मैं महावीर ग्रुप और उसके प्रोजेक्ट्स के बारे में आपकी मदद कर सकता हूँ।",
};

export async function prepareTurn(
  tx: TransactionSql,
  models: AiModels,
  input: TurnInput,
): Promise<PreparedTurn> {
  const question = input.userMessages.at(-1) ?? "";
  const lang = detectLanguage(question);
  const intent = classifyLevel0(question);

  if (intent === "abusive") return { kind: "direct", text: RESPECT[lang], intent, routeLevel: 0 };

  if (intent === "greeting") {
    return {
      kind: "direct",
      intent,
      routeLevel: 0,
      text:
        lang === "en"
          ? `Hello! I'm the ${input.assistantName}. Ask me about Mahavir Group projects, amenities, locations or site visits.`
          : `Namaste! Main ${input.assistantName} hoon. Mahavir Group ke projects, amenities, location ya site visit ke baare mein poochiye.`,
    };
  }

  // A contact shortcut only applies when no project is named ("City Centre RERA number?" is not
  // a request for the company phone number).
  if (intent === "contact" && (await resolveProjects(tx, question)).length === 0) {
    const company = await getCompanyFacts(tx);
    if (company?.phone || company?.email) {
      const lines = [
        "You can reach Mahavir Group here:",
        company.phone ? `- **Phone:** ${company.phone}` : "",
        company.email ? `- **Email:** ${company.email}` : "",
        company.headquarters ? `- **Head office:** ${company.headquarters}` : "",
        ...company.links
          .filter((l) => l.type === "google_maps")
          .map((l) => `- [${l.label}](${l.url})`),
      ];
      return { kind: "direct", intent, routeLevel: 0, text: lines.filter(Boolean).join("\n") };
    }
  }

  // ---- Retrieval (Level 2/3) ----------------------------------------------------
  // Project context: the current question first, then earlier questions (follow-ups),
  // then the website's default project.
  let resolved = await resolveProjects(tx, question);
  if (resolved.length === 0) {
    for (const earlier of input.userMessages.slice(0, -1).reverse().slice(0, 4)) {
      resolved = await resolveProjects(tx, earlier);
      if (resolved.length > 0) break;
    }
  }
  let projectIds = resolved.map((r) => r.id);
  let facts: ProjectFacts[] = await getProjectFacts(tx, projectIds);
  if (facts.length === 0 && input.siteDefaultProjectSlug) {
    const site = await resolveProjects(tx, input.siteDefaultProjectSlug.replace(/-/g, " "));
    projectIds = site.slice(0, 1).map((r) => r.id);
    facts = await getProjectFacts(tx, projectIds);
  }

  const { vectors, tokens } = await embedTexts(models, [question], "query");
  const [company, chunks, allProjects] = await Promise.all([
    getCompanyFacts(tx),
    hybridSearch(tx, {
      text: question,
      vector: vectors[0]!,
      embeddingModel: models.embedding.id,
      projectIds,
      limit: input.retrievalLimit,
    }),
    facts.length === 0 || intent === "project_list" ? listProjects(tx) : Promise.resolve([]),
  ]);

  const knowledge = [
    company ? formatCompanyFacts(company) : "",
    allProjects.length ? formatProjectList(allProjects) : "",
    ...facts.map(formatProjectFacts),
    chunks.length ? `## RELEVANT EXCERPTS\n${formatChunks(chunks)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    kind: "generate",
    routeLevel: facts.length > 1 ? 3 : 2,
    projectSlugs: facts.map((f) => f.slug),
    chunkCount: chunks.length,
    embeddingTokens: tokens,
    system: buildSystemPrompt({
      assistantName: input.assistantName,
      siteFocus: input.siteDefaultProjectSlug ? input.siteName : null,
      knowledge,
      includesPreliminary: input.includesPreliminary,
    }),
  };
}
