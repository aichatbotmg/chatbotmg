/**
 * Validates every recognised file under knowledge-base/. Pure Node + Zod so it runs from
 * the CLI (`pnpm kb:validate`), in tests and later in the admin import pipeline.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, sep } from "node:path";

import { parseCsvRecords } from "./csv";
import { CSV_FILE_SCHEMAS, JSON_FILE_SCHEMAS } from "./file-schemas";

export interface KbIssue {
  file: string;
  level: "error" | "warning";
  message: string;
}

const IGNORED_DIRS = new Set(["schemas", "documents", "extraction-reports"]);
const MARKDOWN_OK = (name: string) => name.endsWith(".md");

function walk(dir: string, root: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (dir === root && IGNORED_DIRS.has(name)) continue;
      walk(full, root, out);
    } else {
      out.push(full);
    }
  }
}

export function validateKnowledgeBase(root = "knowledge-base"): {
  files: number;
  issues: KbIssue[];
} {
  const files: string[] = [];
  walk(root, root, files);
  const issues: KbIssue[] = [];

  for (const file of files) {
    const name = basename(file);
    const rel = relative(root, file).split(sep).join("/");
    const isTemplate = rel.startsWith("templates/");
    const tierFolder = rel.split("/")[0];
    const expectedTier =
      tierFolder === "preliminary" || tierFolder === "approved" ? tierFolder : undefined;

    if (name in JSON_FILE_SCHEMAS) {
      let data: unknown;
      try {
        data = JSON.parse(readFileSync(file, "utf8"));
      } catch (error) {
        issues.push({
          file: rel,
          level: "error",
          message: `invalid JSON: ${(error as Error).message}`,
        });
        continue;
      }
      const schema = JSON_FILE_SCHEMAS[name as keyof typeof JSON_FILE_SCHEMAS];
      const result = schema.safeParse(data);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            file: rel,
            level: "error",
            message: `${issue.path.join(".") || "(root)"}: ${issue.message}`,
          });
        }
        continue;
      }
      const tier = (result.data as { meta: { knowledgeTier: string } }).meta.knowledgeTier;
      if (!isTemplate && expectedTier === undefined) {
        issues.push({
          file: rel,
          level: "error",
          message: "knowledge files must live under preliminary/ or approved/",
        });
      } else if (expectedTier !== undefined && tier !== expectedTier) {
        issues.push({
          file: rel,
          level: "error",
          message: `knowledgeTier '${tier}' does not match folder '${expectedTier}/'`,
        });
      }
      if (name === "project.json" && !isTemplate) {
        const folder = rel.split("/")[2];
        const projectSlug = (result.data as { project: { slug: string } }).project.slug;
        if (folder !== projectSlug) {
          issues.push({
            file: rel,
            level: "error",
            message: `slug '${projectSlug}' does not match folder '${folder}'`,
          });
        }
      }
    } else if (name in CSV_FILE_SCHEMAS) {
      const schema = CSV_FILE_SCHEMAS[name as keyof typeof CSV_FILE_SCHEMAS];
      try {
        const { records } = parseCsvRecords(readFileSync(file, "utf8"));
        records.forEach((record, i) => {
          const result = schema.safeParse(record);
          if (!result.success) {
            for (const issue of result.error.issues) {
              issues.push({
                file: rel,
                level: "error",
                message: `row ${i + 2} ${issue.path.join(".")}: ${issue.message}`,
              });
            }
          }
        });
      } catch (error) {
        issues.push({ file: rel, level: "error", message: (error as Error).message });
      }
    } else if (!MARKDOWN_OK(name) && name !== ".gitkeep") {
      issues.push({
        file: rel,
        level: "warning",
        message: "unrecognised file; it will not be imported",
      });
    }
  }
  return { files: files.length, issues };
}
