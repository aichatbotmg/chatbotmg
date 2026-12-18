/**
 * Usage:
 *   pnpm kb:import                      # preliminary tier, auto-publish (local only)
 *   pnpm kb:import:approved             # approved tier, left in review for an admin to publish
 * Reads .env.local. Uses DATABASE_URL_ADMIN and the configured embedding model (Gemini in live
 * mode, mock embeddings in mock mode). Re-running is safe: unchanged scopes are skipped, and a
 * change of embedding model re-embeds everything.
 */
import { existsSync } from "node:fs";

import { importKnowledge, type KnowledgeTier } from "../../src/features/knowledge/importer";
import { createAiModels } from "../../src/lib/ai/factory";
import { connect } from "../../src/lib/db/connect";
import { parseServerEnv } from "../../src/lib/env/schema";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = process.argv.slice(2);
const tier = (args[args.indexOf("--tier") + 1] ?? "preliminary") as KnowledgeTier;
const publish = args.includes("--publish");

async function main() {
  const env = parseServerEnv(process.env);
  if (tier === "preliminary" && !env.allowPreliminaryKnowledge) {
    console.warn(
      "Note: KNOWLEDGE_ALLOW_PRELIMINARY is not enabled, so the chatbot will not show this knowledge.",
    );
  }
  const url = env.supabase.adminDatabaseUrl;
  if (!url) {
    console.error("DATABASE_URL_ADMIN is not set. Run `pnpm db:start` then `pnpm db:env`.");
    process.exit(1);
  }
  const models = createAiModels(env);
  console.info(
    `Importing knowledge-base/${tier} with embeddings from ${models.embedding.id} (${models.isMock ? "MOCK" : models.provider})…`,
  );
  const sql = connect(url, { max: 1 });
  try {
    const results = await importKnowledge(sql, {
      root: "knowledge-base",
      tier,
      publish,
      models,
      log: (m) => console.info(`  ${m}`),
    });
    const imported = results.filter((r) => r.status === "imported");
    console.info(
      `Done: ${imported.length} imported, ${results.length - imported.length} unchanged/empty.`,
    );
    if (tier === "approved")
      console.info("Approved versions are in review; publish them from the admin dashboard.");
  } finally {
    await sql.end();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
