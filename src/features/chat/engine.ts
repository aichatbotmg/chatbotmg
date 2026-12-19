/**
 * Prepares one chat turn: a Level 0/1 deterministic reply, or retrieval + grounded system prompt.
 * Pure orchestration over injected dependencies so it is testable without a server.
 *
 * Levels: 0 = canned reply (no AI, no retrieval), 1 = answered from an admin FAQ (no AI),
 * 2 = one project or general question (standard model), 3 = several projects (complex model).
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
  searchFaqs,
  type CompanyFacts,
  type MatchedFaq,
  type ProjectFacts,
} from "@/features/retrieval/queries";
import { detectLanguage } from "@/features/knowledge/normalize";

import {
  formatChunks,
  formatCompanyFacts,
  formatFaqs,
  formatProjectFacts,
  formatProjectList,
} from "./format";
import { buildSystemPrompt } from "./prompt";
import { classifyLevel0, isShortFollowUp, wantsLeadForm } from "./router";

export interface TurnInput {
  question: string;
  /** Earlier user messages of this session, oldest first (from the database). */
  earlierUserMessages: string[];
  assistantName: string;
  siteDefaultProjectSlug: string | null;
  siteName: string;
  retrievalLimit: number;
  includesPreliminary: boolean;
}

/** Shown under the answer: the customer can request a call back / site visit. */
export interface LeadFormHint {
  projectSlug: string | null;
  projectName: string | null;
}

/** An admin FAQ is used verbatim only when the question is essentially the same question. */
export const FAQ_DIRECT_SIMILARITY = 0.8;

export type PreparedTurn =
  | {
      kind: "direct";
      text: string;
      intent: string;
      routeLevel: 0 | 1;
      leadForm: LeadFormHint | null;
    }
  | {
      kind: "generate";
      system: string;
      routeLevel: 2 | 3;
      projectSlugs: string[];
      chunkCount: number;
      faqCount: number;
      /** False when nothing specific was found (only company basics): flagged for review. */
      knowledgeFound: boolean;
      embeddingTokens: number;
      leadForm: LeadFormHint | null;
    };

type Lang = "en" | "hi" | "hinglish";

const RESPECT: Record<Lang, string> = {
  en: "Please keep the conversation respectful. I'm happy to help with Mahavir Group and its projects.",
  hinglish:
    "Kripya baatcheet shishtachar se karein. Main Mahavir Group ke projects mein aapki madad kar sakta hoon.",
  hi: "कृपया बातचीत शालीनता से करें। मैं महावीर ग्रुप और उसके प्रोजेक्ट्स के बारे में आपकी मदद कर सकता हूँ।",
};

const THANKS: Record<Lang, string> = {
  en: "You're welcome! Is there anything else you'd like to know about our projects?",
  hinglish: "Aapka swagat hai! Kya aap kisi aur project ke baare mein jaanna chahenge?",
  hi: "आपका स्वागत है! क्या आप किसी और प्रोजेक्ट के बारे में जानना चाहेंगे?",
};

function leadText(lang: Lang, projectName: string | null): string {
  const about = projectName ? ` for ${projectName}` : "";
  if (lang === "hi")
    return `ज़रूर! कृपया नीचे दिए फ़ॉर्म में अपना नाम और मोबाइल नंबर भरें, हमारी सेल्स टीम आपसे संपर्क करेगी${projectName ? ` (${projectName})` : ""}। साइट विज़िट का समय टीम आपसे बात करके तय करेगी।`;
  if (lang === "hinglish")
    return `Zaroor! Neeche diye form mein apna naam aur mobile number bhariye, hamari sales team aapko call karegi${projectName ? ` (${projectName})` : ""}. Site visit ka samay team aapse baat karke confirm karegi.`;
  return `Happy to arrange that${about}! Please share your name and mobile number in the form below and our sales team will call you. For a site visit, the team will confirm a convenient time with you.`;
}

function greetingText(lang: Lang, assistantName: string): string {
  return lang === "en"
    ? `Hello! I'm the ${assistantName}. Ask me about Mahavir Group projects, amenities, locations or site visits.`
    : `Namaste! Main ${assistantName} hoon. Mahavir Group ke projects, amenities, location ya site visit ke baare mein poochiye.`;
}

function contactText(company: CompanyFacts): string {
  const lines = [
    "You can reach Mahavir Group here:",
    company.phone ? `- **Phone:** ${company.phone}` : "",
    company.email ? `- **Email:** ${company.email}` : "",
    company.headquarters ? `- **Head office:** ${company.headquarters}` : "",
    ...company.links.filter((l) => l.type === "google_maps").map((l) => `- [${l.label}](${l.url})`),
  ].filter(Boolean);
  return `${lines.join("\n")}\n\nPrefer a call back? Use the form below and our team will contact you.`;
}

interface ProjectContext {
  facts: ProjectFacts[];
  /** Where the project came from: the question itself, the conversation, or the website. */
  source: "question" | "conversation" | "site" | "none";
}

async function resolveProjectContext(
  tx: TransactionSql,
  input: TurnInput,
): Promise<ProjectContext> {
  const current = await resolveProjects(tx, input.question);
  if (current.length > 0) {
    return {
      facts: await getProjectFacts(
        tx,
        current.map((r) => r.id),
      ),
      source: "question",
    };
  }
  for (const earlier of input.earlierUserMessages.slice().reverse().slice(0, 4)) {
    const found = await resolveProjects(tx, earlier);
    if (found.length > 0) {
      return {
        facts: await getProjectFacts(
          tx,
          found.map((r) => r.id),
        ),
        source: "conversation",
      };
    }
  }
  if (input.siteDefaultProjectSlug) {
    const site = await resolveProjects(tx, input.siteDefaultProjectSlug.replace(/-/g, " "));
    const facts = await getProjectFacts(
      tx,
      site.slice(0, 1).map((r) => r.id),
    );
    if (facts.length > 0) return { facts, source: "site" };
  }
  return { facts: [], source: "none" };
}

function leadHint(facts: ProjectFacts[]): LeadFormHint {
  const only = facts.length === 1 ? facts[0] : undefined;
  return { projectSlug: only?.slug ?? null, projectName: only?.name ?? null };
}

export async function prepareTurn(
  tx: TransactionSql,
  models: AiModels,
  input: TurnInput,
): Promise<PreparedTurn> {
  const question = input.question;
  const lang = detectLanguage(question);
  const intent = classifyLevel0(question);

  if (intent === "abusive")
    return { kind: "direct", text: RESPECT[lang], intent, routeLevel: 0, leadForm: null };
  if (intent === "greeting")
    return {
      kind: "direct",
      text: greetingText(lang, input.assistantName),
      intent,
      routeLevel: 0,
      leadForm: null,
    };
  if (intent === "thanks")
    return { kind: "direct", text: THANKS[lang], intent, routeLevel: 0, leadForm: null };

  if (intent === "lead_request") {
    const ctx = await resolveProjectContext(tx, input);
    const hint = leadHint(ctx.facts);
    return {
      kind: "direct",
      text: leadText(lang, hint.projectName),
      intent,
      routeLevel: 0,
      leadForm: hint,
    };
  }

  // A contact shortcut only applies when no project is named ("City Centre RERA number?" is not
  // a request for the company phone number).
  if (intent === "contact" && (await resolveProjects(tx, question)).length === 0) {
    const company = await getCompanyFacts(tx);
    if (company?.phone || company?.email) {
      return {
        kind: "direct",
        intent,
        routeLevel: 0,
        text: contactText(company),
        leadForm: { projectSlug: null, projectName: null },
      };
    }
  }

  // ---- Retrieval (Level 1–3) ----------------------------------------------------
  const ctx = await resolveProjectContext(tx, input);
  const facts = ctx.facts;
  const projectIds = facts.map((f) => f.id);

  // An admin FAQ that asks the same question is answered directly: no AI call at all.
  const faqs: MatchedFaq[] = await searchFaqs(tx, question, projectIds);
  const topFaq = faqs[0];
  if (topFaq && topFaq.similarity >= FAQ_DIRECT_SIMILARITY && !isShortFollowUp(question)) {
    return {
      kind: "direct",
      intent: "faq",
      routeLevel: 1,
      text: topFaq.answer,
      leadForm: wantsLeadForm(question) ? leadHint(facts) : null,
    };
  }

  // Short follow-ups ("and the price?") are searched together with the project they refer to.
  const searchText =
    ctx.source !== "question" && facts.length > 0 && isShortFollowUp(question)
      ? `${facts.map((f) => f.name).join(" ")} ${question}`
      : question;

  const { vectors, tokens } = await embedTexts(models, [searchText], "query");
  const [company, chunks, allProjects] = await Promise.all([
    getCompanyFacts(tx),
    hybridSearch(tx, {
      text: searchText,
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
    faqs.length ? `## APPROVED FAQ ANSWERS\n${formatFaqs(faqs)}` : "",
    chunks.length ? `## RELEVANT EXCERPTS\n${formatChunks(chunks)}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    kind: "generate",
    routeLevel: facts.length > 1 ? 3 : 2,
    projectSlugs: facts.map((f) => f.slug),
    chunkCount: chunks.length,
    faqCount: faqs.length,
    knowledgeFound: facts.length > 0 || faqs.length > 0 || chunks.length > 0,
    embeddingTokens: tokens,
    leadForm: wantsLeadForm(question) ? leadHint(facts) : null,
    system: buildSystemPrompt({
      assistantName: input.assistantName,
      siteFocus: input.siteDefaultProjectSlug ? input.siteName : null,
      knowledge,
      includesPreliminary: input.includesPreliminary,
    }),
  };
}
