import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prepareTurn, type TurnInput } from "@/features/chat/engine";
import {
  createSession,
  findSession,
  loadHistory,
  recordTurn,
  spendSince,
} from "@/features/chat/sessions";
import { saveLead } from "@/features/leads/lead";
import { importKnowledge } from "@/features/knowledge/importer";
import {
  getCompanyFacts,
  getProjectFacts,
  hybridSearch,
  listProjects,
  resolveProjects,
} from "@/features/retrieval/queries";
import { embedTexts } from "@/lib/ai/embeddings";
import { createAiModels } from "@/lib/ai/factory";
import { connect, type Sql, type TransactionSql } from "@/lib/db/connect";
import { parseServerEnv } from "@/lib/env/schema";

import { createMigratedDatabase, startPgliteServer } from "../support/pglite";

const models = createAiModels(parseServerEnv({ APP_ENV: "test" }));
let db: PGlite;
let sql: Sql;
let stop: () => Promise<void>;

/** Run as the public chat role, with or without preliminary knowledge enabled. */
function asRuntime<T>(allowPreliminary: boolean, fn: (tx: TransactionSql) => Promise<T>) {
  return sql.begin(async (tx) => {
    await tx`set local role chatbot_runtime`;
    await tx`select set_config('app.allow_preliminary_knowledge', ${allowPreliminary ? "on" : ""}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

beforeAll(async () => {
  db = await createMigratedDatabase({ seed: true });
  const server = await startPgliteServer(db, 55432);
  stop = server.stop;
  sql = connect(server.url, { max: 1 });
}, 60_000);

afterAll(async () => {
  await sql?.end();
  await stop?.();
  await db?.close();
});

describe("knowledge importer (preliminary website knowledge)", () => {
  it("imports and publishes the company and every project", async () => {
    const results = await importKnowledge(sql, {
      root: "knowledge-base",
      tier: "preliminary",
      publish: true,
      models,
    });
    expect(results.filter((r) => r.status === "imported")).toHaveLength(11);
    expect(results.every((r) => r.status !== "imported" || r.published)).toBe(true);
    expect(results.reduce((n, r) => n + (r.chunks ?? 0), 0)).toBeGreaterThan(20);
  }, 60_000);

  it("is idempotent: a second run changes nothing", async () => {
    const results = await importKnowledge(sql, {
      root: "knowledge-base",
      tier: "preliminary",
      publish: true,
      models,
    });
    expect(results.every((r) => r.status === "unchanged")).toBe(true);
    const [row] = await sql<
      { n: number }[]
    >`select count(*)::int as n from public.knowledge_versions`;
    expect(row!.n).toBe(11);
  }, 60_000);

  it("links Suncity sub-projects to their parent", async () => {
    const rows = await sql<{ slug: string }[]>`
      select c.slug from public.projects c join public.projects p on p.id = c.parent_project_id
      where p.slug = 'suncity' order by c.slug`;
    expect(rows.map((r) => r.slug)).toEqual([
      "suncity-anantam",
      "suncity-extension",
      "suncity-samosaran",
    ]);
  });
});

describe("retrieval as the chatbot runtime role", () => {
  it("hides preliminary knowledge unless explicitly enabled", async () => {
    const hidden = await asRuntime(false, (tx) => listProjects(tx));
    expect(hidden).toEqual([]);
    const visible = await asRuntime(true, (tx) => listProjects(tx));
    expect(visible.map((p) => p.slug)).toContain("bhaavbhumi");
    expect(visible).toHaveLength(10);
  });

  it("resolves project names, misspellings and the most specific alias", async () => {
    const r1 = await asRuntime(true, (tx) =>
      resolveProjects(tx, "Bhavbhumi me clubhouse hai kya?"),
    );
    expect(r1[0]?.slug).toBe("bhaavbhumi");
    const r2 = await asRuntime(true, (tx) =>
      resolveProjects(tx, "Suncity Extension ke 4 BHK bungalow"),
    );
    expect(r2[0]?.slug).toBe("suncity-extension");
    expect(r2.map((r) => r.slug)).not.toContain("suncity");
    const r3 = await asRuntime(true, (tx) =>
      resolveProjects(tx, "Tell me about Durg Trade Center"),
    );
    expect(r3[0]?.slug).toBe("durg-trade-centre");
    const none = await asRuntime(true, (tx) => resolveProjects(tx, "what is the weather today"));
    expect(none).toEqual([]);
  });

  it("returns structured facts with tier, conflicts and links", async () => {
    const facts = await asRuntime(true, async (tx) => {
      const ids = (await resolveProjects(tx, "bhaavbhumi and city centre")).map((r) => r.id);
      return getProjectFacts(tx, ids);
    });
    const bhaav = facts.find((f) => f.slug === "bhaavbhumi")!;
    expect(bhaav.tier).toBe("preliminary");
    expect(bhaav.units.map((u) => u.bedrooms)).toEqual([3, 4, 5, 6]);
    expect(bhaav.links.filter((l) => l.type === "virtual_tour")).toHaveLength(4);
    expect(bhaav.amenities.map((a) => a.name)).toContain("Clubhouse");
    expect(facts.find((f) => f.slug === "city-centre")!.rera.status).toBe("conflicting");
  });

  it("returns company facts and contact details", async () => {
    const company = await asRuntime(true, (tx) => getCompanyFacts(tx));
    expect(company?.phone).toBe("+91 76980 22222");
    expect(company?.links.some((l) => l.type === "google_maps")).toBe(true);
  });

  it("finds relevant chunks with hybrid search, scoped to the project", async () => {
    const text = "Bhaavbhumi clubhouse open gym amenities";
    const { vectors } = await embedTexts(models, [text], "query");
    const chunks = await asRuntime(true, async (tx) => {
      const ids = (await resolveProjects(tx, text)).map((r) => r.id);
      return hybridSearch(tx, {
        text,
        vector: vectors[0]!,
        embeddingModel: models.embedding.id,
        projectIds: ids,
        limit: 5,
      });
    });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0]!.content).toMatch(/Bhaavbhumi/);
    expect(chunks.every((c) => c.projectSlug === "bhaavbhumi" || c.projectSlug === null)).toBe(
      true,
    );
  });

  it("cannot read leads or drafts even with preliminary enabled", async () => {
    await expect(asRuntime(true, (tx) => tx`select name from public.leads`)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("chat turn preparation (routing + grounding)", () => {
  const base: Omit<TurnInput, "question" | "earlierUserMessages"> = {
    assistantName: "Mahavir Group Assistant",
    siteDefaultProjectSlug: null,
    siteName: "Mahavir Group corporate website",
    retrievalLimit: 5,
    includesPreliminary: true,
  };
  const turn = (userMessages: string[], extra: Partial<TurnInput> = {}) =>
    asRuntime(true, (tx) =>
      prepareTurn(tx, models, {
        ...base,
        ...extra,
        question: userMessages.at(-1)!,
        earlierUserMessages: userMessages.slice(0, -1),
      }),
    );

  it("answers greetings and contact requests without AI (Level 0)", async () => {
    expect(await turn(["namaste"])).toMatchObject({ kind: "direct", intent: "greeting" });
    const contact = await turn(["What is your phone number?"]);
    expect(contact.kind).toBe("direct");
    expect(contact.kind === "direct" && contact.text).toContain("+91 76980 22222");
  });

  it("grounds project questions in structured facts and excerpts", async () => {
    const t = await turn(["Bhaavbhumi mein kitne BHK villas hain?"]);
    expect(t.kind).toBe("generate");
    if (t.kind !== "generate") return;
    expect(t.projectSlugs).toEqual(["bhaavbhumi"]);
    expect(t.system).toContain("6 BHK villa");
    expect(t.system).toContain("NO APPROVED CURRENT PRICING");
    expect(t.system).toContain("<knowledge>");
  });

  it("carries the project into follow-up questions", async () => {
    const t = await turn(["Tell me about Mangalam City", "Does it have a clubhouse?"]);
    expect(t.kind === "generate" && t.projectSlugs).toEqual(["mangalam-city"]);
  });

  it("uses the site's default project when none is mentioned", async () => {
    const t = await turn(["What amenities are there?"], {
      siteDefaultProjectSlug: "suncity-anantam",
      siteName: "Suncity Anantam",
    });
    expect(t.kind === "generate" && t.projectSlugs).toEqual(["suncity-anantam"]);
    expect(t.kind === "generate" && t.system).toContain("Mandir");
  });

  it("lists all projects for general questions and never quotes conflicting RERA data", async () => {
    const list = await turn(["Which projects do you have in Rajnandgaon?"]);
    expect(list.kind === "generate" && list.system).toContain("ALL PUBLISHED PROJECTS");
    const cc = await turn(["City Centre RERA number?"]);
    expect(cc.kind === "generate" && cc.system).toContain("do not quote");
  });

  it("routes call-back and site-visit requests to the lead form, not to the AI", async () => {
    const t = await turn(["Tell me about Mangalam City", "please call me back"]);
    expect(t).toMatchObject({
      kind: "direct",
      intent: "lead_request",
      leadForm: { projectSlug: "mangalam-city" },
    });
    // A real question that also asks for a visit is answered AND offers the form.
    const both = await turn(["What is the plot size in Bhaavbhumi? I want to visit the site"]);
    expect(both.kind).toBe("generate");
    expect(both.leadForm).toMatchObject({ projectSlug: "bhaavbhumi" });
  });

  it("treats office space as a property question, not a request for the phone number", async () => {
    const t = await turn(["Do you have office space for sale?"]);
    expect(t.kind).toBe("generate");
  });

  it("searches short follow-ups together with the project they refer to", async () => {
    const t = await turn(["Tell me about Suncity Anantam", "amenities?"]);
    expect(t.kind === "generate" && t.projectSlugs).toEqual(["suncity-anantam"]);
    expect(t.kind === "generate" && t.system).toContain("Mandir");
  });

  it("compares several projects as a complex (Level 3) request", async () => {
    const t = await turn(["Compare Suncity Anantam and Suncity Samosaran amenities"]);
    expect(t.kind === "generate" && t.routeLevel).toBe(3);
  });
});

describe("chat sessions and persistence (as chatbot runtime)", () => {
  it("creates a session, finds it only for its site, and records a turn", async () => {
    const created = await asRuntime(true, (tx) => createSession(tx, "mahavir-main", null));
    expect(created?.token).toBeTruthy();
    const token = created!.token;
    expect(await asRuntime(true, (tx) => findSession(tx, token, "demo-local"))).toBeNull();
    const session = (await asRuntime(true, (tx) => findSession(tx, token, "mahavir-main")))!;
    expect(session.messageCount).toBe(0);

    await asRuntime(true, (tx) =>
      recordTurn(tx, {
        session,
        question: "Bhaavbhumi?",
        answer: "Villas",
        language: "en",
        intent: "knowledge_query",
        routeLevel: 2,
        latencyMs: 12.5,
        requestId: "req-1",
        status: "success",
        usage: {
          purpose: "chat_standard",
          provider: "mock",
          modelId: "mock-chat-v1",
          inputTokens: 10,
          outputTokens: 5,
          cachedInputTokens: 0,
          reasoningTokens: 0,
          estimatedCostUsd: 0.0001,
          pricingVersionId: null,
        },
        embedding: { provider: "mock", modelId: "mock-embedding-v1", tokens: 3 },
        gap: "low_confidence",
      }),
    );
    const after = (await asRuntime(true, (tx) => findSession(tx, token, "mahavir-main")))!;
    expect(after.messageCount).toBe(1);
    const rows = await sql<
      { role: string }[]
    >`select role from public.chat_messages where session_id = ${session.id} order by id`;
    expect(rows.map((r) => r.role)).toEqual(["user", "assistant"]);
    const [usage] = await sql<
      { n: number }[]
    >`select count(*)::int as n from public.ai_usage_logs where request_id = 'req-1'`;
    expect(usage!.n).toBe(2); // chat + query embedding
    const [gap] = await sql<
      { reason: string; message_id: bigint | null }[]
    >`select reason, message_id from public.unanswered_questions where session_id = ${session.id}`;
    expect(gap).toMatchObject({ reason: "low_confidence" });
    expect(gap!.message_id).not.toBeNull();

    // Conversation context comes from the database, oldest first.
    const history = await asRuntime(true, (tx) => loadHistory(tx, session.id));
    expect(history).toEqual([
      { role: "user", content: "Bhaavbhumi?" },
      { role: "assistant", content: "Villas" },
    ]);
    // The runtime can check the budget without reading usage rows.
    expect(
      await asRuntime(true, (tx) => spendSince(tx, new Date(Date.now() - 3600_000))),
    ).toBeCloseTo(0.0001, 6);
    await expect(
      asRuntime(true, (tx) => tx`select estimated_cost_usd from public.ai_usage_logs`),
    ).rejects.toThrow(/permission denied/);
  });

  it("saves call-back requests without letting the runtime read them back", async () => {
    const created = await asRuntime(true, (tx) => createSession(tx, "mahavir-main", null));
    const session = (await asRuntime(true, (tx) =>
      findSession(tx, created!.token, "mahavir-main"),
    ))!;
    const request = {
      site: "mahavir-main",
      idempotencyKey: "lead-test-key-0000001",
      name: "Test Customer",
      mobile: "98765 43210",
      projectSlug: "bhaavbhumi",
      wantsSiteVisit: true,
      preferredDate: null,
      preferredTimeSlot: "morning" as const,
      consent: true as const,
    };
    const save = () =>
      asRuntime(true, (tx) =>
        saveLead(tx, {
          request,
          mobileE164: "+919876543210",
          websiteId: session.websiteId,
          sessionId: session.id,
        }),
      );
    const first = await save();
    expect(first.duplicate).toBe(false);
    expect((await save()).duplicate).toBe(true); // double-click safe
    const [lead] = await sql<{ mobile_e164: string; project: string }[]>`
      select l.mobile_e164, p.slug as project from public.leads l
      join public.projects p on p.id = l.preferred_project_id where l.id = ${first.leadId}`;
    expect(lead).toEqual({ mobile_e164: "+919876543210", project: "bhaavbhumi" });
    const [visit] = await sql<{ status: string }[]>`
      select status from public.site_visit_requests where lead_id = ${first.leadId}`;
    expect(visit!.status).toBe("requested");
  });

  it("stores only a hash of the session token", async () => {
    const created = await asRuntime(true, (tx) => createSession(tx, "mahavir-main", null));
    const leaked = await sql<
      { n: number }[]
    >`select count(*)::int as n from public.chat_sessions where token_hash = ${created!.token}`;
    expect(leaked[0]!.n).toBe(0);
  });
});
