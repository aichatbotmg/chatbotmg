# 0004: Guarded mock mode

**Decision:** `APP_MODE=mock` is permitted only with `APP_ENV=development|test`. Validation runs in
`next.config.ts` (dev/build/start) and `instrumentation.ts` (server start). A production Node
build in mock mode also needs `ALLOW_MOCK_IN_PRODUCTION_BUILD=true`, which is itself rejected
outside development/test and on Vercel production. Mock output is labelled `[MOCK RESPONSE]` and
the UI shows a banner.
**Verified:** a server started with `APP_ENV=production APP_MODE=mock` fails during startup and
accepts no connections.
