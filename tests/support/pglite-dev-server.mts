// Test helper: a migrated + seeded + imported in-memory Postgres on 127.0.0.1:55499 for smoke
// tests without Docker. Not a substitute for local Supabase.
import { importKnowledge } from "../../src/features/knowledge/importer";
import { createAiModels } from "../../src/lib/ai/factory";
import { connect } from "../../src/lib/db/connect";
import { parseServerEnv } from "../../src/lib/env/schema";
import { createMigratedDatabase, startPgliteServer } from "./pglite";

const db = await createMigratedDatabase({ seed: true });
const server = await startPgliteServer(db, 55499);
const sql = connect(server.url, { max: 1 });
await importKnowledge(sql, {
  root: "knowledge-base",
  tier: "preliminary",
  publish: true,
  models: createAiModels(parseServerEnv({ APP_ENV: "test" })),
});
await sql.end();
console.info(`READY ${server.url}`);
