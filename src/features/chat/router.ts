/**
 * Level 0 deterministic routing: cheap, no AI call. Only fires when intent is unambiguous;
 * anything else goes to retrieval + generation. Refined with moderation in a later phase.
 */
import { normalizeText } from "@/features/knowledge/normalize";

export type Level0Intent = "greeting" | "contact" | "project_list" | "abusive" | null;

const GREETING =
  /^(hi+|hello+|hey+|namaste|namaskar|good (morning|afternoon|evening)|hii+|helo|नमस्ते|नमस्कार)( (there|ji|sir|madam))?$/;
const CONTACT =
  /\b(contact|phone|mobile|number|call|email|mail|address|office|whatsapp|sampark|नंबर|फोन|पता)\b/;
const PROJECT_LIST =
  /\b(which|what|all|list|kaun|konse|kitne)\b.*\bprojects?\b|\bprojects? (list|kaun|konse)\b/;
// Minimal, explicit list; full multilingual moderation (with obfuscation handling) is Phase 4b.
const ABUSE = /\b(fuck|f\*ck|bitch|bastard|madarchod|behenchod|bhenchod|chutiya|gaandu|harami)\b/;

export function classifyLevel0(message: string): Level0Intent {
  const q = normalizeText(message);
  if (!q) return null;
  const words = q.split(" ").length;
  if (ABUSE.test(q) && words <= 6) return "abusive";
  if (GREETING.test(q)) return "greeting";
  if (
    CONTACT.test(q) &&
    words <= 8 &&
    !/\b(project|plot|villa|bungalow|shop|price|rate|rera|bhk|size|amenit\w*)\b/.test(q)
  )
    return "contact";
  if (PROJECT_LIST.test(q) && words <= 10) return "project_list";
  return null;
}
