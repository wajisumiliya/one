# Hasani One V3 — Render maintenance gateway

This replaces the earlier Cloudflare controller design. **Deploy nothing and do not edit the existing production rewrite rules until the isolated gateway is verified.** The configured application origins remain unchanged (seven Pages origins and the Render Payroll origin).

## 1. Provision isolated infrastructure

- Create a dedicated maintenance metadata PostgreSQL database (not any payroll, purchases or other application database). Run `schema.sql` against this new database only, after separate approval. The table has one row; fresh state is normal mode. The gateway never creates or changes schema at startup.
- Create a Render **Node Web Service** from this review branch, with Root Directory `maintenance`, build `npm install --omit=dev`, start `npm start`, health check `/health`. Use an instance that does not sleep for a production gateway. No static-site rules point to this service initially.
- Set `MAINTENANCE_DATABASE_URL` to the dedicated TLS PostgreSQL URL, and `MAINTENANCE_CONTROL_KEY` to a separate random secret of at least 32 characters, in the Render service Environment only.
- Verify new service `/health`, fixed routing, authentication, all eight document routes, API mutations with synthetic fixtures (no live writes), cookie and redirect behavior, static assets, exports and attendance. Existing application origins must be independently protected before a claim of full maintenance coverage. Do not test sensitive live operations without approval.

## 2. Render rewrite plan — keep existing source, action and order

Only after isolated verification, export/record the original rules and arrange an approved cutover from their screenshot inventory. Replace each destination with the new gateway URL followed by the **same source path including its wildcard**, e.g. `https://<gateway>.onrender.com/school/*`. The gateway reproduces each previous destination mapping from `routes.mjs`. Do not change source or action. All 19 rows:

| Existing source | Original destination |
| --- | --- |
| /po | https://hasani-po-tracker.pages.dev/ |
| /_next/* | https://hasani-po-tracker.pages.dev/_next/* |
| /hasani-books-logo-horizontal.png | https://hasani-po-tracker.pages.dev/hasani-books-logo-horizontal.png |
| /teal-pearl-scene.png | https://hasani-po-tracker.pages.dev/teal-pearl-scene.png |
| /hasani-books-logo-stacked.png | https://hasani-po-tracker.pages.dev/hasani-books-logo-stacked.png |
| /school | https://hasani-school-purchase.pages.dev/ |
| /school/* | https://hasani-school-purchase.pages.dev/* |
| /assets | https://hbasets.pages.dev/ |
| /assets/* | https://hbasets.pages.dev/* |
| /quotation | https://hbquo.pages.dev/ |
| /quotation/* | https://hbquo.pages.dev/* |
| /order | https://hasani-orders.pages.dev/order/ |
| /order/* | https://hasani-orders.pages.dev/order/* |
| /fleet | https://hbfleet.pages.dev/ |
| /fleet/* | https://hbfleet.pages.dev/* |
| /payroll | https://hasanihub.onrender.com/payroll/ |
| /payroll/* | https://hasanihub.onrender.com/payroll/* |
| /uniform/* | https://hbuni.pages.dev/uniform/* |
| /uniform | https://hbuni.pages.dev/uniform/ |

Keep the existing static portal files, service worker, admin, and IAM routing unchanged. Render serves real static files before applying rewrite rules. Verify that the shared portal /assets files remain accessible. The gateway matches a fixed allowlist, forwards requests and responses with streaming, does not follow redirects, and disables HTTP caching. Review any upstream cookie domain/path and Location headers in real browser tests.

## 3. Connect the Super Admin panel

- In existing `hasani-workspace-api` Render Environment, set `MAINTENANCE_CONTROL_URL=https://<gateway>.onrender.com/v1/control` and the same `MAINTENANCE_CONTROL_KEY` as the private server-to-server control key. Leave `MAINTENANCE_CONTROL_ENABLED=false` until all routes and direct origins pass verification. There is no browser-visible key.
- After approved cutover and successful normal-mode verification, enable the panel via `MAINTENANCE_CONTROL_ENABLED=true`. Global policy remains off until an authorized administrator confirms a change. Use existing Hasani One Super Admin login. Each change needs password confirmation and an explicit confirmation. Restore all clears scheduled and individual policies. Changes reject stale revisions; audit identifies shared workspace-admin role, not a person, with latest 50 entries.
- Maintenance response is HTTP 503 JSON on API and non-document routes and a self-contained 3D maintenance page on document routes, with a real MYT restoration date if specified, no-store, Retry-After and refresh every 60 seconds. Scheduled windows expire on access.
- Verify direct application origin protections separately. A Render rewrite cannot intercept a user's direct request to another public origin. Existing offline/PWA tabs may render cached pages, but gateway requests are blocked. Do not enable global maintenance without checking direct mutation paths and the dedicated attendance/punch ingestion and synchronization routes. Those critical operations need an explicitly authenticated exemption at the origin/router if they use a gated path. In-flight transactions aren't terminated. No separate IT bypass is implemented.
- If gateway/control database is unavailable, matched apps fail closed (503). Keep an independent administrator/recovery route; rollback restores the original 19 rewrite rules using the saved inventory. Monitor planned downtime separately from unexpected outages.

Run local regression suite from repository root: `node --test api/*.test.js monitor/*.test.mjs maintenance/test/*.test.mjs`. Local HTTP integration uses in-memory state and mock origins, plus SQL adapter tests; live upstream and actual Postgres integration need isolated infrastructure and approval.
