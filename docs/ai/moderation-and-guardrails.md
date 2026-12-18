# Moderation, domain restriction and guardrails (Phase 4 design)

Seven independent layers; the system prompt is never the only control.

1. **Request validation:** schema, session token, message length (`CHAT_MAX_MESSAGE_CHARS`),
   request size, per-IP and per-session rate limits.
2. **Input moderation:** deterministic multilingual rules (English, Devanagari Hindi, Romanised
   Hindi) with normalisation against obfuscation (leetspeak, repeated letters, spacing,
   homoglyphs); configurable rules in `moderation_rules`; provider moderation for uncertain cases.
3. **Intent classification:** includes out-of-scope, abusive, prompt-injection and
   confidential-information intents; uses conversation context for follow-ups.
4. **Authorised retrieval:** runtime role can read only published knowledge (database-enforced).
5. **Grounded generation:** structured facts override model text.
6. **Output validation:** unsupported prices/availability, unknown URLs, unapproved commitments
   ("guaranteed returns", "confirmed visit"), confidential data, inappropriate language.
   Critical segments are buffered and validated before display; free prose streams.
7. **Monitoring:** redacted moderation events, injection attempts, unanswered questions, feedback,
   false-positive review in the admin dashboard.

## Behaviour

- **Purely abusive, no enquiry:** short fixed reply, no AI call; repeated abuse → temporary block
  (`chat_sessions.blocked_until`).
- **Abuse plus a real enquiry, or an angry complaint:** answer the legitimate part professionally.
  Negative feedback about the company is never suppressed.
- **Credible threats or safety issues:** fixed escalation message and an admin alert, not "spam".
- **Out of scope:** one-line redirection in the customer's language.
- **False positives are measured** on the evaluation set; blocking legitimate customers is a defect.
