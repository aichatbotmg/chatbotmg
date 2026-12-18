import { embedMany } from "ai";

import type { AiModels } from "./types";

/** Embed texts and verify the vector size matches the database column (no silent mixing). */
export async function embedTexts(
  models: AiModels,
  texts: readonly string[],
  purpose: "document" | "query",
  abortSignal?: AbortSignal,
): Promise<{ vectors: number[][]; tokens: number }> {
  if (texts.length === 0) return { vectors: [], tokens: 0 };
  const result = await embedMany({
    model: models.embedding.model,
    values: [...texts],
    providerOptions: models.embedding.options(purpose) as never,
    abortSignal,
    maxRetries: 2,
  });
  for (const v of result.embeddings) {
    if (v.length !== models.embedding.dimensions) {
      throw new Error(
        `Embedding model '${models.embedding.id}' returned ${v.length} dimensions; expected ${models.embedding.dimensions}.`,
      );
    }
  }
  return { vectors: result.embeddings, tokens: result.usage?.tokens ?? 0 };
}

export function toPgVector(vector: readonly number[]): string {
  return `[${vector.map((v) => (Number.isFinite(v) ? v.toFixed(7) : "0")).join(",")}]`;
}
