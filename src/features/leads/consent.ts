/**
 * Consent shown in the chat's call-back form (client-safe module). Changing the wording requires
 * a new version: the version is stored with every lead. Wording awaits business/legal approval.
 */
export const LEAD_CONSENT = {
  version: "lead-consent-v1-draft",
  text: "I agree that Mahavir Group may contact me by phone, SMS or WhatsApp about this enquiry.",
} as const;
