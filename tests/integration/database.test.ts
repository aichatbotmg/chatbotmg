import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { asRole, createMigratedDatabase } from "../support/pglite";

const USERS = {
  manager: "11111111-1111-4111-8111-111111111111",
  analyst: "22222222-2222-4222-8222-222222222222",
  sales: "33333333-3333-4333-8333-333333333333",
  stranger: "44444444-4444-4444-8444-444444444444", // signed in, but not an admin
};

let db: PGlite;

async function projectId(slug: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from public.projects where slug = $1", [
    slug,
  ]);
  return r.rows[0]!.id;
}

async function draftVersion(slug: string, tier: "preliminary" | "approved" = "approved", n = 1) {
  const pid = await projectId(slug);
  const r = await db.query<{ id: string }>(
    `insert into public.knowledge_versions (scope_type, project_id, version_number, tier)
     values ('project', $1, $2, $3) returning id`,
    [pid, n, tier],
  );
  return { pid, versionId: r.rows[0]!.id };
}

beforeAll(async () => {
  db = await createMigratedDatabase({ seed: true });
  for (const id of Object.values(USERS))
    await db.query("insert into auth.users (id) values ($1)", [id]);
  await db.query(
    `insert into public.admin_profiles (user_id, display_name, role) values
       ($1, 'Manager', 'knowledge_manager'), ($2, 'Analyst', 'analyst'), ($3, 'Sales', 'sales')`,
    [USERS.manager, USERS.analyst, USERS.sales],
  );
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe("schema", () => {
  it("enables row level security on every public table", async () => {
    const r = await db.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and not rowsecurity",
    );
    expect(r.rows).toEqual([]);
  });

  it("seeds no knowledge versions at all (knowledge comes from the importer)", async () => {
    const r = await db.query<{ n: number }>(
      "select count(*)::int as n from public.knowledge_versions",
    );
    expect(r.rows[0]!.n).toBe(0);
  });

  it("enforces Indian mobile numbers and explicit consent on leads", async () => {
    const site = (
      await db.query<{ id: string }>("select id from public.websites where site_key='mahavir-main'")
    ).rows[0]!.id;
    const base = `insert into public.leads (website_id, idempotency_key, name, mobile_e164, consent_to_contact, consent_text_version)`;
    await expect(
      db.query(`${base} values ($1, 'k1', 'A', '+911234567890', true, 'v1')`, [site]),
    ).rejects.toThrow();
    await expect(
      db.query(`${base} values ($1, 'k2', 'A', '+919876543210', false, 'v1')`, [site]),
    ).rejects.toThrow();
    await expect(
      db.query(`${base} values ($1, 'k3', 'A', '+919876543210', true, 'v1')`, [site]),
    ).resolves.toBeDefined();
  });

  it("stores 1536-dimension embeddings and a simple-config full text vector", async () => {
    const { pid, versionId: v } = await draftVersion("bhaavbhumi");
    const doc = await db.query<{ id: string }>(
      `insert into public.knowledge_documents (knowledge_version_id, project_id, doc_type, title, content_md, content_sha256)
       values ($1, $2, 'description', 'Test', 'Clubhouse aur garden', repeat('a', 64)) returning id`,
      [v, pid],
    );
    const embedding = `[${Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
    await db.query(
      `insert into public.knowledge_chunks (document_id, knowledge_version_id, project_id, chunk_index, content, token_count, embedding, embedding_model)
       values ($1, $2, $3, 0, 'Clubhouse aur garden', 5, $4, 'test-model')`,
      [doc.rows[0]!.id, v, pid, embedding],
    );
    const r = await db.query<{ distance: number; matched: boolean }>(
      `select embedding <=> $1::extensions.vector as distance,
              fts @@ plainto_tsquery('simple', 'clubhouse garden') as matched
         from public.knowledge_chunks limit 1`,
      [embedding],
    );
    expect(r.rows[0]!.distance).toBeCloseTo(0, 6);
    expect(r.rows[0]!.matched).toBe(true);
  });
});

describe("row level security", () => {
  it("gives anonymous users no table access", async () => {
    await expect(
      asRole(db, "anon", null, () => db.query("select * from public.websites")),
    ).rejects.toThrow(/permission denied/);
  });

  it("gives signed-in non-admins nothing", async () => {
    const r = await asRole(db, "authenticated", USERS.stranger, () =>
      db.query("select * from public.projects"),
    );
    expect(r.rows).toEqual([]);
  });

  it("prevents analysts from writing knowledge or reading leads", async () => {
    await expect(
      asRole(db, "authenticated", USERS.analyst, () =>
        db.query("insert into public.projects (slug) values ('x-test')"),
      ),
    ).rejects.toThrow(/row-level security/);
    const leads = await asRole(db, "authenticated", USERS.analyst, () =>
      db.query("select * from public.leads"),
    );
    expect(leads.rows).toEqual([]);
    const salesLeads = await asRole(db, "authenticated", USERS.sales, () =>
      db.query("select * from public.leads"),
    );
    expect(salesLeads.rows.length).toBeGreaterThan(0);
  });

  it("lets the chatbot runtime insert a lead but not read personal data", async () => {
    const site = (
      await db.query<{ id: string }>("select id from public.websites where site_key='mahavir-main'")
    ).rows[0]!.id;
    const inserted = await asRole(db, "chatbot_runtime", null, () =>
      db.query<{ id: string }>(
        `insert into public.leads (website_id, idempotency_key, name, mobile_e164, consent_to_contact, consent_text_version)
         values ($1, 'runtime-1', 'B', '+919812345678', true, 'v1') returning id`,
        [site],
      ),
    );
    expect(inserted.rows[0]!.id).toBeTruthy();
    await expect(
      asRole(db, "chatbot_runtime", null, () =>
        db.query("select name, mobile_e164 from public.leads"),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asRole(db, "chatbot_runtime", null, () => db.query("select * from public.admin_profiles")),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asRole(db, "chatbot_runtime", null, () =>
        db.query("update public.knowledge_versions set status = 'published'"),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("refuses site visit requests that claim to be already scheduled", async () => {
    const lead = (await db.query<{ id: string }>("select id from public.leads limit 1")).rows[0]!
      .id;
    await expect(
      asRole(db, "chatbot_runtime", null, () =>
        db.query(
          "insert into public.site_visit_requests (lead_id, status) values ($1, 'scheduled')",
          [lead],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("knowledge publication", () => {
  it("publishes atomically, hides drafts from the runtime and freezes published facts", async () => {
    const { pid } = await draftVersion("suncity-anantam");
    await db.query(
      "insert into public.project_profiles (knowledge_version_id, project_id, official_name) select id, project_id, 'Suncity Anantam' from public.knowledge_versions where project_id = $1",
      [pid],
    );

    const runtimeBefore = await asRole(db, "chatbot_runtime", null, () =>
      db.query("select * from public.project_profiles where project_id = $1", [pid]),
    );
    expect(runtimeBefore.rows).toEqual([]); // draft is invisible

    // Direct status change is refused even for a knowledge manager.
    await expect(
      asRole(db, "authenticated", USERS.manager, () =>
        db.query(
          "update public.knowledge_versions set status = 'published' where project_id = $1",
          [pid],
        ),
      ),
    ).rejects.toThrow(/publish_knowledge_version/);

    await asRole(db, "authenticated", USERS.manager, async () => {
      await db.query(
        "update public.knowledge_versions set status = 'in_review' where project_id = $1",
        [pid],
      );
      const v = await db.query<{ id: string }>(
        "select id from public.knowledge_versions where project_id = $1",
        [pid],
      );
      await db.query("select public.publish_knowledge_version($1)", [v.rows[0]!.id]);
    });

    const runtimeAfter = await asRole(db, "chatbot_runtime", null, () =>
      db.query<{ official_name: string }>(
        "select official_name from public.project_profiles where project_id = $1",
        [pid],
      ),
    );
    expect(runtimeAfter.rows.map((r) => r.official_name)).toEqual(["Suncity Anantam"]);

    await expect(
      asRole(db, "authenticated", USERS.manager, () =>
        db.query(
          "update public.project_profiles set summary_md = 'changed' where project_id = $1",
          [pid],
        ),
      ),
    ).rejects.toThrow(/create a new draft version/);

    // Version 2 supersedes version 1; exactly one published version per scope.
    await asRole(db, "authenticated", USERS.manager, async () => {
      const v2 = await db.query<{ id: string }>(
        `insert into public.knowledge_versions (scope_type, project_id, version_number, status, tier)
         values ('project', $1, 2, 'in_review', 'approved') returning id`,
        [pid],
      );
      await db.query(
        "insert into public.project_profiles (knowledge_version_id, project_id, official_name) values ($1, $2, 'Suncity Anantam')",
        [v2.rows[0]!.id, pid],
      );
      await db.query("select public.publish_knowledge_version($1)", [v2.rows[0]!.id]);
    });
    const statuses = await db.query<{ version_number: number; status: string }>(
      "select version_number, status from public.knowledge_versions where project_id = $1 order by version_number",
      [pid],
    );
    expect(statuses.rows).toEqual([
      { version_number: 1, status: "superseded" },
      { version_number: 2, status: "published" },
    ]);

    const audit = await db.query<{ n: number }>(
      "select count(*)::int as n from public.audit_logs where action = 'knowledge.publish'",
    );
    expect(audit.rows[0]!.n).toBe(2);
  });

  it("refuses publication by non-managers", async () => {
    const { versionId: v } = await draftVersion("city-centre");
    await expect(
      asRole(db, "authenticated", USERS.sales, () =>
        db.query("select public.publish_knowledge_version($1)", [v]),
      ),
    ).rejects.toThrow(/not authorised/);
  });
});

describe("knowledge tiers", () => {
  it("hides published preliminary knowledge from the runtime unless explicitly enabled", async () => {
    const { pid, versionId } = await draftVersion("mangalam-city", "preliminary");
    await db.query(
      "insert into public.project_profiles (knowledge_version_id, project_id, official_name) values ($1, $2, 'Mangalam City')",
      [versionId, pid],
    );
    await asRole(db, "authenticated", USERS.manager, async () => {
      await db.query("update public.knowledge_versions set status = 'in_review' where id = $1", [
        versionId,
      ]);
      await db.query("select public.publish_knowledge_version($1)", [versionId]);
    });

    const query = () =>
      db.query("select official_name from public.project_profiles where project_id = $1", [pid]);
    const hidden = await asRole(db, "chatbot_runtime", null, query);
    expect(hidden.rows).toEqual([]);

    await db.query("select set_config('app.allow_preliminary_knowledge', 'on', false)");
    try {
      const visible = await asRole(db, "chatbot_runtime", null, query);
      expect(visible.rows).toHaveLength(1);
    } finally {
      await db.query("select set_config('app.allow_preliminary_knowledge', '', false)");
    }
  });

  it("keeps separate published versions per tier for the same project", async () => {
    const pid = await projectId("mangalam-city");
    const approved = await db.query<{ id: string }>(
      `insert into public.knowledge_versions (scope_type, project_id, version_number, tier, status)
       values ('project', $1, 1, 'approved', 'in_review') returning id`,
      [pid],
    );
    await asRole(db, "authenticated", USERS.manager, () =>
      db.query("select public.publish_knowledge_version($1)", [approved.rows[0]!.id]),
    );
    const r = await db.query<{ tier: string; status: string }>(
      "select tier, status from public.knowledge_versions where project_id = $1 order by tier",
      [pid],
    );
    expect(r.rows).toEqual([
      { tier: "approved", status: "published" },
      { tier: "preliminary", status: "published" },
    ]);
  });

  it("does not let a reviewed version change tier", async () => {
    const { versionId } = await draftVersion("smart-city", "preliminary");
    await db.query("update public.knowledge_versions set status = 'in_review' where id = $1", [
      versionId,
    ]);
    await expect(
      db.query("update public.knowledge_versions set tier = 'approved' where id = $1", [versionId]),
    ).rejects.toThrow(/tier/);
  });
});
