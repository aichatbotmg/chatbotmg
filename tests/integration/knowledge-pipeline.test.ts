import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prepareTurn, type TurnInput } from "@/features/chat/engine";
import { createSession, findSession, recordTurn } from "@/features/chat/sessions";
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
  const base: Omit<TurnInput, "userMessages"> = {
    assistantName: "Mahavir Group Assistant",
    siteDefaultProjectSlug: null,
    siteName: "Mahavir Group corporate website",
    retrievalLimit: 5,
    includesPreliminary: true,
  };
  const turn = (userMessages: string[], extra: Partial<TurnInput> = {}) =>
    asRuntime(true, (tx) => prepareTurn(tx, models, { ...base, ...extra, userMessages }));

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
        provider: "mock",
        modelId: "mock-chat-v1",
        inputTokens: 10,
        outputTokens: 5,
        latencyMs: 12.5,
        requestId: "req-1",
        status: "success",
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
    expect(usage!.n).toBe(1);
  });

  it("stores only a hash of the session token", async () => {
    const created = await asRuntime(true, (tx) => createSession(tx, "mahavir-main", null));
    const leaked = await sql<
      { n: number }[]
    >`select count(*)::int as n from public.chat_sessions where token_hash = ${created!.token}`;
    expect(leaked[0]!.n).toBe(0);
  });
});
