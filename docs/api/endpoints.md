# API endpoints

| Method | Path                          | Status  | Description                                                                        |
| ------ | ----------------------------- | ------- | ---------------------------------------------------------------------------------- |
| GET    | `/api/health`                 | Phase 1 | `{status, appEnv, mode, optionalServices, time}`; no secrets; `no-store`           |
| GET    | `/api/widget-config/[site]`   | Phase 1 | Public launcher config; CORS for the site's origins only; 404 for unknown/inactive |
| GET    | `/embed/[site]?host=<origin>` | Phase 1 | Chat iframe page; per-site `frame-ancestors`; 404 for unknown/inactive             |
| GET    | `/widget.js`                  | Phase 1 | Loader; `max-age=300, stale-while-revalidate`                                      |
| POST   | `/api/chat/session`           | Phase 4 | Issue short-lived session token for a site                                         |
| POST   | `/api/chat/messages`          | Phase 4 | Send a message; streamed response (AI SDK protocol / SSE)                          |
| POST   | `/api/chat/feedback`          | Phase 5 | Rate a response                                                                    |
| POST   | `/api/leads`                  | Phase 5 | Create lead (idempotency key, consent); success only after DB commit               |
| POST   | `/api/site-visits`            | Phase 5 | Create a site visit **request**                                                    |
