/** Normalisation shared by the importer (aliases, FAQs) and retrieval (user queries). */
export function normalizeText(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function detectLanguage(text: string): "en" | "hi" | "hinglish" {
  const devanagari = (text.match(/\p{Script=Devanagari}/gu) ?? []).length;
  const latin = (text.match(/[a-z]/gi) ?? []).length;
  if (devanagari > 0 && devanagari >= latin) return "hi";
  // Romanised Hindi markers (very small heuristic; refined in the routing phase).
  if (/\b(hai|kya|ke|ki|ka|mein|batao|chahiye|kitna|kaha|nahi|aur)\b/i.test(text))
    return "hinglish";
  return "en";
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
