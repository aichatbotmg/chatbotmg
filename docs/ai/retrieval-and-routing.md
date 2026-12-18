# Hybrid retrieval and query routing (Phase 4 design)

## Routing levels

| Level         | Handles                                                                           | AI calls              | Example                                       |
| ------------- | --------------------------------------------------------------------------------- | --------------------- | --------------------------------------------- |
| 0 Direct      | Greetings, contact info, brochure/map/tour links, clear out-of-scope, clear abuse | none                  | "hi", "brochure bhejo"                        |
| 1 FAQ / cache | Approved FAQ match (trigram + embedding), valid cached answer                     | 0 (or 1 embedding)    | "Is there a clubhouse?"                       |
| 2 Standard    | Descriptions, amenities, connectivity, follow-ups, recommendations                | 1 fast model call     | "Bhaavbhumi ke paas school hai?"              |
| 3 Complex     | Multi-project comparison, several constraints, synthesis                          | 1 stronger model call | "Compare plots under 30 lakh in two projects" |

The router is deterministic first (normalised text, keyword/intent rules, alias lookup,
conversation state). A lightweight model classification is used only for messages the rules
cannot place confidently, and its output is Zod-validated. Never more than one generation call
per ordinary message.

## Retrieval (run in parallel)

1. **Entity resolution:** project mentions via exact alias → trigram similarity → conversation
   state (`current_project_id`). Ambiguous → ask which project.
2. **Structured facts:** predefined parameterised queries per intent (pricing, availability,
   RERA, unit types, links). The model never writes SQL.
3. **Hybrid chunks:** vector top-k (cosine) + FTS top-k (`simple` config) restricted to published
   versions and the site's project scope, fused with Reciprocal Rank Fusion
   (`score = Σ 1/(60 + rank)`), 3–6 chunks by default (`RETRIEVAL_MAX_CHUNKS`).
4. **Deterministic computation:** budgets (lakh/crore), unit conversions (sqft/sqm/sqyd/acre),
   comparisons are computed in code, not by the model.

## Grounding rules

- Critical facts (price, availability, RERA, possession, approvals) are rendered from structured
  rows via templates with their dates; the model writes connecting prose only.
- Stale, missing or conflicting data → say so and offer the sales team; never estimate.
- Cache keys include site, project, language, intent and the published knowledge version id(s);
  publication invalidates them. Personalised replies are not cached.
