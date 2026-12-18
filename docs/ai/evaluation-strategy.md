# AI evaluation strategy

- Dataset: `evaluations/` (Phase 4), at least 150–200 cases before launch, JSONL, one case per
  line: `id, language, context[], question, expected_intent, expected_behaviour,
required_facts[], expected_sources[], prohibited_claims[], pass_criteria`.
- Coverage: English/Hindi/Hinglish, misspellings, follow-ups, budget recommendations,
  comparisons, pricing/availability/RERA, false assumptions, missing and conflicting knowledge,
  out-of-scope, abuse and obfuscated profanity, legitimate complaints, negative feedback,
  prompt injection, confidential-data requests, fabricated discount/availability attempts.
- Expected answers are **approved by Mahavir Group staff**; the model never defines ground truth.
- Scoring: deterministic checks first (required facts present, prohibited claims absent, correct
  intent, correct refusal); model-graded rubric only for tone/language quality, spot-checked by humans.
- Targets: ≥95% factual accuracy on the approved set; zero known errors on pricing,
  availability, RERA and legal facts; false-positive moderation rate tracked per release.
- Model comparison: same dataset across candidate models: accuracy, Hindi/Hinglish quality,
  latency (TTFT and total), tokens and cost per _successful_ answer. Choose on measured results.
- Embedding comparison: retrieval recall@k on the same questions for each embedding candidate.
- Run in CI on every change to prompts, routing or retrieval (mock providers for structure,
  real providers in a scheduled job once credentials exist).
