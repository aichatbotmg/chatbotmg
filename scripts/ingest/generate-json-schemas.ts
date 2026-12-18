// Usage: pnpm kb:schemas. Writes JSON Schema files for editor validation of knowledge files.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { JSON_FILE_SCHEMAS } from "../../src/features/knowledge/file-schemas";

const outDir = join("knowledge-base", "schemas");
mkdirSync(outDir, { recursive: true });
const written = new Set<string>();
for (const [fileName, schema] of Object.entries(JSON_FILE_SCHEMAS)) {
  const out = join(outDir, fileName.replace(/\.json$/, ".schema.json"));
  if (written.has(out)) continue;
  const json = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  writeFileSync(out, `${JSON.stringify(json, null, 2)}\n`);
  written.add(out);
}
console.info(`Wrote ${written.size} JSON Schema files to ${outDir}`);
