/**
 * Level 0 deterministic routing: cheap, no AI call. Only fires when intent is unambiguous;
 * anything else goes to retrieval + generation.
 *
 * Rules of thumb:
 * - A message that names a property detail (price, plot, office space, brochure...) is a real
 *   question and is never answered by a canned reply.
 * - "Call me back" / "I want a site visit" is a lead request: the chat shows the request form.
 *   Short pure requests get a canned reply; longer ones are answered by the model and the form
 *   is still offered (see `wantsLeadForm`).
 */
import { normalizeText } from "@/features/knowledge/normalize";

export type Level0Intent =
  "greeting" | "thanks" | "contact" | "project_list" | "lead_request" | "abusive" | null;

const GREETING =
  /^(hi+|hello+|hey+|namaste|namaskar|good (morning|afternoon|evening)|hii+|helo|नमस्ते|नमस्कार)( (there|ji|sir|madam|team))?$/;
const THANKS =
  /^((ok(ay)?|great|nice|cool|sure) )?(thanks?( you)?( (so|very) much)?|thank u|thx|dhanyavaad|dhanyavad|dhanyawad|shukriya|धन्यवाद|शुक्रिया)( (ji|sir|madam|bye))?$|^(ok|okay|bye|goodbye|ok bye)$/;

// Asking for the company's contact details. "office" alone is NOT a contact word: "office
// space" is a commercial property question.
const CONTACT =
  /\b(contact|phone|mobile|number|email|e mail|whatsapp|helpline|address|sampark|नंबर|फोन|पता|संपर्क)\b/;

// Words that make a message a property question rather than a request for contact details.
const PROPERTY_DETAIL =
  /\b(project|projects|plot|plots|villa|villas|bungalow|bungalows|flat|flats|apartment|shop|shops|showroom|office space|offices|commercial|residential|price|prices|rate|rates|cost|rera|bhk|size|sqft|amenit\w*|brochure|floor plan|possession|loan|emi|location of|map)\b/;

// The customer wants to be contacted or to visit.
const LEAD =
  /\b(call ?back|call me|contact me|reach me|ring me|site visit|visit (the )?(site|project)|book(ing)? (a )?(site )?visit|schedule (a )?visit|want to visit|wanna visit|visit karna|visit karni|dekhne aana|interested in buying|i am interested|i m interested|im interested|want to buy|talk to (sales|someone|an agent|agent|executive)|speak (to|with) (sales|someone|an agent|executive)|baat karni|baat karna|call karo|call kijiye|call kar do|फोन कीजिए|विजिट)\b/;

const PROJECT_LIST =
  /\b(which|what|all|list|kaun|konse|kaunse|kitne)\b.*\bprojects?\b|\bprojects? (list|kaun|konse)\b/;

// Minimal, explicit list; full multilingual moderation (with obfuscation handling) is Phase 4b.
const ABUSE = /\b(fuck|f\*ck|bitch|bastard|madarchod|behenchod|bhenchod|chutiya|gaandu|harami)\b/;

export function classifyLevel0(message: string): Level0Intent {
  const q = normalizeText(message);
  if (!q) return null;
  const words = q.split(" ").length;
  if (ABUSE.test(q) && words <= 6) return "abusive";
  if (GREETING.test(q)) return "greeting";
  if (THANKS.test(q)) return "thanks";
  const hasDetail = PROPERTY_DETAIL.test(q);
  if (LEAD.test(q) && words <= 10 && !hasDetail) return "lead_request";
  if (CONTACT.test(q) && words <= 8 && !hasDetail && !LEAD.test(q)) return "contact";
  if (PROJECT_LIST.test(q) && words <= 10) return "project_list";
  return null;
}

/** True when the customer asks to be called or to visit, even inside a longer question. */
export function wantsLeadForm(message: string): boolean {
  return LEAD.test(normalizeText(message));
}

/** Short follow-ups ("and the price?", "clubhouse?") rely on the earlier conversation. */
export function isShortFollowUp(message: string): boolean {
  const q = normalizeText(message);
  return q.length > 0 && q.split(" ").length <= 6;
}
