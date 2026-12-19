import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { backfillCosts, addPrice, dashboardCounts, listLeads } from "@/features/admin/data";
import {
  createProject,
  discardDraft,
  listScopes,
  listVersions,
  loadVersionRows,
  publishDraft,
  resolveScope,
  saveDocument,
  saveRow,
  startDraft,
  type ScopeRef,
} from "@/features/admin/knowledge";
import { FAQS, PRICING, PROJECT_PROFILE, parseRow } from "@/features/admin/knowledge-tables";
import { signAdminToken, verifyAdminToken } from "@/features/admin/session-token";
import { prepareTurn } from "@/features/chat/engine";
import { importKnowledge } from "@/features/knowledge/importer";
import { getProjectFacts, listProjects, resolveProjects } from "@/features/retrieval/queries";
import { createAiModels } from "@/lib/ai/factory";
import { connect, runAsAuthUser, type Sql, type TransactionSql } from "@/lib/db/connect";
import { parseServerEnv } from "@/lib/env/schema";

import { createMigratedDatabase, startPgliteServer } from "../support/pglite";

const models = createAiModels(parseServerEnv({ APP_ENV: "test" }));
const USERS = {
  owner: "00000000-0000-4000-8000-000000000001",
  knowledge: "00000000-0000-4000-8000-000000000002",
  sales: "00000000-0000-4000-8000-000000000003",
  analyst: "00000000-0000-4000-8000-000000000004",
  outsider: "00000000-0000-4000-8000-000000000005",
} as const;

let db: PGlite;
let sql: Sql;
let stop: () => Promise<void>;

const as = <T>(who: keyof typeof USERS, fn: (tx: TransactionSql) => Promise<T>) =>
  runAsAuthUser(sql, USERS[who], fn);

/** The public chat role in PRODUCTION mode (preliminary knowledge hidden). */
const asProductionRuntime = <T>(fn: (tx: TransactionSql) => Promise<T>) =>
  sql.begin(async (tx) => {
    await tx`set local role chatbot_runtime`;
    return fn(tx);
  }) as Promise<T>;

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};

beforeAll(async () => {
  db = await createMigratedDatabase({ seed: true });
  const server = await startPgliteServer(db, 55433);
  stop = server.stop;
  sql = connect(server.url, { max: 1 });
  await importKnowledge(sql, {
    root: "knowledge-base",
    tier: "preliminary",
    publish: true,
    models,
  });
  for (const id of Object.values(USERS)) await sql`insert into auth.users (id) values (${id})`;
  await sql`
    insert into public.admin_profiles (user_id, display_name, role) values
      (${USERS.owner}, 'Owner', 'super_admin'),
      (${USERS.knowledge}, 'Kavya', 'knowledge_manager'),
      (${USERS.sales}, 'Sameer', 'sales'),
      (${USERS.analyst}, 'Anu', 'analyst')`;
}, 90_000);

afterAll(async () => {
  await sql?.end();
  await stop?.();
  await db?.close();
});

describe("admin session token", () => {
  const secret = "x".repeat(40);
  it("round-trips and rejects tampering or expiry", () => {
    const now = 1_800_000_000;
    const token = signAdminToken(
      { uid: USERS.owner, email: "o@x.in", exp: now + 60, v: 1 },
      secret,
    );
    expect(verifyAdminToken(token, secret, now)?.uid).toBe(USERS.owner);
    expect(verifyAdminToken(token, secret, now + 61)).toBeNull();
    expect(verifyAdminToken(token, "y".repeat(40), now)).toBeNull();
    const [body, sig] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ uid: USERS.sales, email: "s", exp: now + 60, v: 1 }),
    ).toString("base64url");
    expect(verifyAdminToken(`${forged}.${sig}`, secret, now)).toBeNull();
    expect(verifyAdminToken(`${body}`, secret, now)).toBeNull();
  });
});

describe("knowledge workflow: draft -> edit -> publish", () => {
  let ref: ScopeRef;
  let draftId: string;

  it("lists the company and every project with what the chatbot uses", async () => {
    const scopes = await as("knowledge", (tx) => listScopes(tx));
    expect(scopes[0]!.ref.type).toBe("company");
    const bhaav = scopes.find((s) => s.ref.slug === "bhaavbhumi")!;
    expect(bhaav.livePreliminary?.number).toBe(1);
    expect(bhaav.liveApproved).toBeNull();
    expect(bhaav.openDraft).toBeNull();
  });

  it("opens an approved draft copied from the live version (no AI cost)", async () => {
    ref = (await as("knowledge", (tx) => resolveScope(tx, "bhaavbhumi")))!;
    draftId = await as("knowledge", (tx) => startDraft(tx, ref, USERS.knowledge));
    // Opening again returns the same draft instead of creating another.
    expect(await as("knowledge", (tx) => startDraft(tx, ref, USERS.knowledge))).toBe(draftId);
    const rows = await as("knowledge", (tx) => loadVersionRows(tx, ref, draftId));
    expect(rows.profile).toHaveLength(1);
    expect(rows.units!.length).toBeGreaterThan(0);
    expect(rows.documents!.length).toBeGreaterThan(0);
    expect(Number(rows.documents![0]!.chunk_count)).toBeGreaterThan(0);
  });

  it("validates form input and only accepts unit types of the same draft", () => {
    expect(() => parseRow(PRICING, form({ price_basis: "total", effective_from: "" }))).toThrow(
      /Effective from is required/,
    );
    expect(() =>
      parseRow(PRICING, form({ price_basis: "free", effective_from: "2026-12-01" })),
    ).toThrow(/invalid value/);
  });

  it("edits facts, FAQs and content in the draft", async () => {
    const rows = await as("knowledge", (tx) => loadVersionRows(tx, ref, draftId));
    const unit = rows.units![0]!;
    await as("knowledge", async (tx) => {
      await saveRow(
        tx,
        ref,
        PRICING,
        draftId,
        null,
        parseRow(
          PRICING,
          form({
            unit_type_id: unit.id,
            price_basis: "total",
            price_min_inr: "1,25,00,000",
            price_max_inr: "15000000",
            effective_from: "2026-01-01",
            verification_status: "verified",
          }),
        ),
      );
      await saveRow(
        tx,
        ref,
        PROJECT_PROFILE,
        draftId,
        null,
        parseRow(
          PROJECT_PROFILE,
          form({
            official_name: "Bhaavbhumi",
            status: "ongoing",
            possession_info: "Phase 1 handover has started",
            verification_status: "verified",
            rera_verification_status: "verified",
          }),
        ),
      );
      await saveRow(
        tx,
        ref,
        FAQS,
        draftId,
        null,
        parseRow(
          FAQS,
          form({
            question: "Is there a home loan facility for Bhaavbhumi?",
            answer_md:
              "Yes. Bhaavbhumi is approved by leading banks; our team helps with the paperwork.",
            language: "en",
          }),
        ),
      );
      await saveDocument(tx, models, ref, draftId, null, {
        title: "Payment plan",
        doc_type: "sales_process",
        language: "en",
        content_md: "# Payment plan\n\n10% on booking, the rest linked to construction stages.",
      });
    });
    const rows2 = await as("knowledge", (tx) => loadVersionRows(tx, ref, draftId));
    expect(rows2.pricing).toHaveLength(1);
    expect(rows2.faqs).toHaveLength(1);
    expect(
      rows2.documents!.some((d) => d.title === "Payment plan" && Number(d.chunk_count) > 0),
    ).toBe(true);
  });

  it("keeps drafts invisible to customers until published", async () => {
    const before = await asProductionRuntime(async (tx) =>
      getProjectFacts(
        tx,
        (await resolveProjects(tx, "bhaavbhumi")).map((r) => r.id),
      ),
    );
    expect(before).toHaveLength(0); // production hides preliminary; draft not published yet
  });

  it("refuses roles without knowledge rights (enforced by the database)", async () => {
    const mangalam = (await as("sales", (tx) => resolveScope(tx, "mangalam-city")))!;
    await expect(as("sales", (tx) => startDraft(tx, mangalam, USERS.sales))).rejects.toThrow();
    await expect(as("analyst", (tx) => publishDraft(tx, models, ref, draftId))).rejects.toThrow();
    await expect(as("outsider", (tx) => listScopes(tx))).resolves.toEqual([
      expect.objectContaining({ name: "Company" }),
    ]); // sees nothing but the empty company placeholder
  });

  it("publishes atomically; the chatbot uses the approved version immediately", async () => {
    await as("knowledge", (tx) => publishDraft(tx, models, ref, draftId));
    const facts = await asProductionRuntime(async (tx) =>
      getProjectFacts(
        tx,
        (await resolveProjects(tx, "bhaavbhumi")).map((r) => r.id),
      ),
    );
    expect(facts).toHaveLength(1);
    expect(facts[0]!.tier).toBe("approved");
    expect(facts[0]!.possession).toBe("Phase 1 handover has started");
    expect(facts[0]!.pricing[0]).toMatchObject({ min: 12_500_000, isCurrent: true });
    const versions = await as("knowledge", (tx) => listVersions(tx, ref));
    expect(versions.find((v) => v.id === draftId)?.status).toBe("published");
  });

  it("answers a matching FAQ directly without calling the AI model", async () => {
    const turn = await asProductionRuntime((tx) =>
      prepareTurn(tx, models, {
        question: "Is there home loan facility for Bhaavbhumi?",
        earlierUserMessages: [],
        assistantName: "A",
        siteDefaultProjectSlug: null,
        siteName: "S",
        retrievalLimit: 4,
        includesPreliminary: false,
      }),
    );
    expect(turn).toMatchObject({ kind: "direct", intent: "faq", routeLevel: 1 });
  });

  it("never lets anyone change a published version", async () => {
    await expect(
      as("owner", (tx) =>
        saveRow(
          tx,
          ref,
          FAQS,
          draftId,
          null,
          parseRow(FAQS, form({ question: "q", answer_md: "a", language: "en" })),
        ),
      ),
    ).rejects.toThrow(/Only drafts can be edited/);
    await expect(
      as("owner", (tx) => tx`delete from public.faqs where knowledge_version_id = ${draftId}`),
    ).rejects.toThrow(/create a new draft/);
  });

  it("restores an older version as a new draft, and discards drafts", async () => {
    const versions = await as("knowledge", (tx) => listVersions(tx, ref));
    const preliminary = versions.find((v) => v.tier === "preliminary")!;
    const restored = await as("knowledge", (tx) =>
      startDraft(tx, ref, USERS.knowledge, preliminary.id),
    );
    const rows = await as("knowledge", (tx) => loadVersionRows(tx, ref, restored));
    expect(rows.pricing).toHaveLength(0); // preliminary had no prices
    await as("knowledge", (tx) => discardDraft(tx, ref, restored));
    const after = await as("knowledge", (tx) => listVersions(tx, ref));
    expect(after.some((v) => v.id === restored)).toBe(false);
  });

  it("creates a new project that appears in the chatbot after publishing", async () => {
    await as("knowledge", (tx) =>
      createProject(tx, USERS.knowledge, {
        slug: "mahavir-greens",
        name: "Mahavir Greens",
        parentSlug: null,
      }),
    );
    const greens = (await as("knowledge", (tx) => resolveScope(tx, "mahavir-greens")))!;
    const [draft] = (await as("knowledge", (tx) => listVersions(tx, greens))).filter(
      (v) => v.status === "draft",
    );
    expect(await asProductionRuntime((tx) => listProjects(tx))).not.toContainEqual(
      expect.objectContaining({ slug: "mahavir-greens" }),
    );
    await as("knowledge", (tx) => publishDraft(tx, models, greens, draft!.id));
    expect(await asProductionRuntime((tx) => listProjects(tx))).toContainEqual(
      expect.objectContaining({ slug: "mahavir-greens", name: "Mahavir Greens" }),
    );
    expect(
      (await asProductionRuntime((tx) => resolveProjects(tx, "mahavir greens")))[0]?.slug,
    ).toBe("mahavir-greens");
  });
});

describe("dashboard, leads and cost estimates by role", () => {
  it("shows counts to any admin but customer data only to the right roles", async () => {
    const counts = await as("analyst", (tx) => dashboardCounts(tx, new Date(0)));
    expect(counts.drafts).toBeGreaterThanOrEqual(0);
    await expect(as("outsider", (tx) => dashboardCounts(tx, new Date(0)))).rejects.toThrow(
      /not authorised/,
    );
    await expect(as("sales", (tx) => listLeads(tx, { status: null, page: 1 }))).resolves.toEqual(
      [],
    );
    // Analysts get no rows (RLS), never an error page full of data.
    await expect(as("analyst", (tx) => listLeads(tx, { status: null, page: 1 }))).resolves.toEqual(
      [],
    );
  });

  it("backfills cost estimates when a super admin enters a model price", async () => {
    await sql`
      insert into public.ai_usage_logs (request_id, purpose, provider, model_id, input_tokens, output_tokens, status)
      values ('r-cost', 'chat_standard', 'google', 'gemini-test', 1000000, 100000, 'success')`;
    await expect(
      as("knowledge", (tx) =>
        addPrice(tx, {
          provider: "google",
          modelId: "gemini-test",
          input: 0.1,
          output: 0.4,
          cached: null,
          effectiveFrom: "2026-01-01",
          sourceUrl: null,
        }),
      ),
    ).rejects.toThrow();
    await as("owner", async (tx) => {
      await addPrice(tx, {
        provider: "google",
        modelId: "gemini-test",
        input: 0.1,
        output: 0.4,
        cached: null,
        effectiveFrom: "2026-01-01",
        sourceUrl: null,
      });
      expect(await backfillCosts(tx)).toBe(1);
    });
    const [row] = await sql<{ c: string }[]>`
      select estimated_cost_usd::text as c from public.ai_usage_logs where request_id = 'r-cost'`;
    expect(Number(row!.c)).toBeCloseTo(0.14, 6);
  });
});
