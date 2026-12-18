# 0008: TypeScript 6.0 and ESLint 9

**Context (2026-12-18):** TypeScript 7.1 and ESLint 10 are current, but `typescript-eslint`
supports TypeScript < 6.1 and `eslint-config-next` pulls plugins without ESLint 10 support.
**Decision:** Pin TypeScript 6.0.3 and ESLint ^9.39 (npm marks 9.x deprecated). Revisit when the
plugins support the newer majors; check with `pnpm peers check`.
