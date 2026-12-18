// Usage: pnpm kb:validate [path]   (exit code 1 if any error)
import { validateKnowledgeBase } from "../../src/features/knowledge/validate";

const root = process.argv[2] ?? "knowledge-base";
const { files, issues } = validateKnowledgeBase(root);
for (const issue of issues) {
  const line = `${issue.level.toUpperCase()} ${issue.file}: ${issue.message}`;
  if (issue.level === "error") console.error(line);
  else console.warn(line);
}
const errors = issues.filter((i) => i.level === "error").length;
console.info(`Checked ${files} files: ${errors} error(s), ${issues.length - errors} warning(s).`);
process.exit(errors > 0 ? 1 : 0);
