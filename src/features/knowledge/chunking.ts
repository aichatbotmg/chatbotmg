import { estimateTokens } from "./normalize";

export interface Chunk {
  index: number;
  headingPath: string[];
  content: string;
  tokenCount: number;
}

const TARGET_TOKENS = 450;
const MAX_TOKENS = 600;

/**
 * Heading-aware Markdown chunking. Sections are kept whole when they fit; long sections are
 * split on paragraph boundaries. Each chunk is prefixed with its title/heading path so it is
 * self-describing (e.g. "Bhaavbhumi > Amenities") for both vector and keyword search.
 */
export function chunkMarkdown(markdown: string, title: string): Chunk[] {
  const text = markdown
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\r\n/g, "\n")
    .trim();
  const sections: { path: string[]; body: string[] }[] = [];
  let path: string[] = [title];
  let current: { path: string[]; body: string[] } = { path, body: [] };

  for (const line of text.split("\n")) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      if (current.body.join("").trim()) sections.push(current);
      const level = heading[1]!.length;
      const name = heading[2]!.trim();
      path = level === 1 ? [name] : [...path.slice(0, Math.max(1, level - 1)), name];
      current = { path, body: [] };
    } else {
      current.body.push(line);
    }
  }
  if (current.body.join("").trim()) sections.push(current);

  const chunks: Chunk[] = [];
  const push = (headingPath: string[], body: string) => {
    const content = `${headingPath.join(" > ")}\n\n${body.trim()}`;
    chunks.push({
      index: chunks.length,
      headingPath,
      content,
      tokenCount: estimateTokens(content),
    });
  };

  for (const section of sections) {
    const body = section.body.join("\n").trim();
    if (estimateTokens(body) <= MAX_TOKENS) {
      push(section.path, body);
      continue;
    }
    let buffer = "";
    for (const paragraph of body.split(/\n{2,}/)) {
      if (buffer && estimateTokens(buffer + paragraph) > TARGET_TOKENS) {
        push(section.path, buffer);
        buffer = "";
      }
      buffer += (buffer ? "\n\n" : "") + paragraph;
    }
    if (buffer.trim()) push(section.path, buffer);
  }
  return chunks;
}
