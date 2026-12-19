# HASANI ONE IAM V1.0 — Model A / read-only release candidate
Confidential data must never be committed. This isolated Worker does not alter the public portal, existing Render presence service, any application authentication, Supabase projects, or business databases. Account mutations are intentionally not implemented or exposed pending production read-only verification. Native administration stays authoritative.

## Source inspection and capability register (19 Dec 2026)
| App | Source reviewed | Central integration | Existing native capabilities (not centrally enabled) |
|---|---|---|---|
| School Purchase | `functions/api/[[path]].js`, `src/api.js`, admin management | New server relay: existing active admin cookie + authorized D1 batch reads only account projection. | Create/edit/disable/enable/password/branch; native last-admin guard and session invalidation. |
| PO Tracker | `functions/api/hbpo-user-admin.js`, `supabase/functions/hbpo-user-admin/index.ts`, `app/page.tsx` | New separate Pages Function calls *only* existing HQ-authorized list; rejects redirects and obvious list caps. | Create/update incl password, status, branches and privileges. Do not enable centralized mutations without safeguards and verification. |
| Order System | `src/main.jsx`, `supabase/functions/hb-order-data/index.ts` | Registry + audit import + presence. Existing profile list is direct RLS, client admin fallback is not a trusted proof. Live connector locked until completeness and RLS confirmed. | Native staff and branch workflows; no centralized session revocation asserted. |
| Uniform Tracker | `src/api.ts`, `supabase/functions/admin-users/index.ts`, `20261120000300_online_reads.sql` | Registry + import + presence. Bootstrap returns business data, not sent centrally. Dedicated minimum account endpoint not verified. | Native HQ staff creation/edit/password/status/branch and sales access. |
| Quotation | `public/app.js`, `worker.mjs` | Registry + import + presence. Owner-reported one account; no full roster endpoint. | Existing own-password change only; no central account-management claim. |
| Fleet Care | `fleet-api.js`, `supabase/schema.sql`, `supabase/functions/hbfleet-users/index.ts` | Registry + import + presence. Fleet snapshot includes unrelated vehicle/business records; no dedicated roster verified. | Existing ADMIN create/update/reset/status and last-admin protection; no central access. |
| Company Asset System | `src/app/page.tsx`, `supabase/functions/manage-staff/handler.mjs`, scoped access SQL | Registry + import + presence. Profile listing / Super Admin scope must be verified against deployed RLS. | Native staff create/reset and scoped role/status update. |
| Payroll | `backend/src/server.js`, `admin-management.js`, `lib/services/neon_api.dart` | New Render relay reads only columns of existing Neon app_user, requires existing authenticated unscoped Super Admin. | Native owner-only administration, delegated permissions, existing administrator revocation/version checks. |

All eight are represented, but central live ingestion exists for **three** sources only. These are release candidates and have not passed production smoke tests. Imported baseline (285 accounts, 17 administrators, 264 active, 21 inactive) is historical, not a live count or unique-person count. Quotation is owner-reported. The source roster is not a provider-wide Auth directory; orphan Auth accounts, source pagination defaults and branch permissions must be independently verified before certifying completeness. PO relay refuses 1000+ profiles or missing email; it cannot prove upstream completeness beyond the existing list contract.

## Security and deployment boundaries
- The main repository is public. Never put identities, roster files, allowed admin emails, passwords or secret values in Git. Import JSON directly into the protected workspace instead.
- New hostname **iam.hasanione.com** is a deployment assumption. It must be an authorized Cloudflare-managed hostname; do not modify existing Hasani One routings or DNS if the zone is unavailable. Source relays pin this exact HTTPS origin and fixed app path.
- Separate Cloudflare Access self-hosted app for the IAM hostname. Use an IdP that provides a signed `amr` array containing `mfa`; require identity allowlist + IdP authentication method MFA; enforce independent MFA too where supported. Set Access session duration **at most 1 hour**. Worker separately verifies RS256 signature against the configured team JWKS, issuer, audience, token type, expiry, age, email allowlist and signed MFA claim. If MFA evidence is absent, access is denied. Do not weaken this check. Test on an approved IdP account before importing any identities.
- Three exact ingestion paths `/ingest/school`, `/ingest/po`, `/ingest/payroll` need separate more-specific Access applications with Bypass exclusively on those paths (or equivalent tightly scoped service-auth policy). They are not public data endpoints: POST only, no CORS, per-source random 256-bit relay secret, single-use 5-minute central-admin ticket bound to an application. All other routes, including static assets, require validated Access JWT. Avoid enabling workers.dev or previews. Limit ingress with Cloudflare rate limiting; never log request body/headers.
- Access JWTs and source app auth tokens are never stored. The source app server sees its normal native session only, then sends minimal fields plus a single-use code with its separate server-only key. No password fields, Auth credentials, service-role keys, employee IDs, salary, order or fleet business data leave source. School uses existing auth guard batch; Payroll uses existing authenticate and owner checks; PO uses existing remote HQ check. No Supabase administrative access or migrations.
- Live snapshot and imported snapshot have distinct D1 keys. A successful source relay replaces the latest live snapshot, never the imported record. Invalid or expired tickets fail closed. Source authorization must hold at read time. No background polling with stored credentials. A failed ticket may be consumed; generate another after verifying source.
- Presence uses the unchanged Render aggregate endpoint (`/api/authenticated-online`); unavailable / unsupported counts stay unknown, never become zero. Central session history is observed MFA-approved workspace sessions, NOT application login history. Keep native app logins/history in source.
- Reports: real .xlsx account register (literal cells, no formulas), separate source choice; PDF via browser Print / Save as PDF. Audit events include import, roster reads, sync tickets, successful sync, exports, print attempts; Cloudflare Access logs cover authentication/denials. Logs are application audit records, not tamper-proof WORM. Restrict D1 and Cloudflare account access; set retention according to company policy.
- Do not deploy any source change on production until full source builds/tests and preview smoke tests pass. Existing app authentication, branch scopes, UI and business flows must be regression-tested.
- IAM does not provide SSO, central password storage/recovery, users auto-provisioning, mutation proxy, or automatic password checks. All mutation operations disabled, no endpoint exists. Future release requires per-app tests for last-admin, self-revocation, branch scope, role escalation, disabled sessions, approval, idempotency and audit.

## Windows PowerShell 5.1 deployment (release branches)
Use a new clean directory. All commands assume Node 22+; avoid Node versions unsupported by the original app build.
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/wajisumiliya/one.git one-iam
cd .\one-iam\iam
npm run build
if ($LASTEXITCODE -ne 0) { throw "IAM build failed" }
npm test
if ($LASTEXITCODE -ne 0) { throw "IAM tests failed" }
npx wrangler whoami
npx wrangler d1 create hasani-one-iam
Copy-Item .\wrangler.example.toml .\wrangler.toml
notepad .\wrangler.toml
# Replace database_id, ACCESS_ISSUER and ACCESS_AUD with actual values.
# Verify the Access app + IdP MFA policy and ingress path exceptions first.
# Use the confirmed IAM hostname only. Do not commit wrangler.toml.
npx wrangler d1 migrations apply IAM --local
npx wrangler d1 migrations apply IAM --remote
if ($LASTEXITCODE -ne 0) { throw "IAM migration failed" }
npx wrangler deploy
if ($LASTEXITCODE -ne 0) { throw "IAM deployment failed" }
npx wrangler secret put IAM_ADMIN_EMAILS
# Enter exact approved email(s), comma-separated. Never paste into chat.
```
The worker is initially locked before allowlist configuration. If unauthenticated access ever returns protected data, immediately disable route and roll back. Verify using a non-admin / private browser, expired MFA session, and real approved admin. A wrong Access token is denied even if manually sent.

Generate three independent relay keys in the current PowerShell process. Do not print them or save them in source control. Store the Payroll key directly in the existing Render service secret environment variable using its dashboard; use a secure local password manager to transfer it if needed. Only the source services and IAM receive their matching key:
```powershell
function New-IamKey {
  $bytes = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  return ([BitConverter]::ToString($bytes) -replace '-','').ToLowerInvariant()
}
$SchoolKey = New-IamKey
$PoKey = New-IamKey
$PayrollKey = New-IamKey
$SchoolKey | npx wrangler secret put SYNC_SCHOOL_KEY
$PoKey | npx wrangler secret put SYNC_PO_KEY
$PayrollKey | npx wrangler secret put SYNC_PAYROLL_KEY
```
For preview you may set the keys after deploying the source branches; enable IAM keys only when the matching source is ready. IAM key configuration means connector configured, not live verified.

### School Purchase
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/nmfaizal10/hasani-school-purchase.git school-iam
cd .\school-iam
npm ci
if ($LASTEXITCODE -ne 0) { throw "Dependency install failed" }
npm test
if ($LASTEXITCODE -ne 0) { throw "School tests failed" }
npm run build
if ($LASTEXITCODE -ne 0) { throw "School build failed" }
npm run build:api
if ($LASTEXITCODE -ne 0) { throw "Pages Functions build failed" }
npx wrangler pages deployment list --project-name hasani-school-purchase
# Record current production deployment ID for rollback.
# Configure IAM_SYNC_KEY in project's PREVIEW environment first.
$SchoolKey | npx wrangler pages secret put IAM_SYNC_KEY --project-name hasani-school-purchase --env preview
npx wrangler pages deploy dist --project-name hasani-school-purchase --branch iam-v1-readonly
```
School is Git-integrated. If direct branch deploy is unsupported, let its Git preview build instead; set secret in Pages dashboard. Preserve all existing environment bindings. After verifying real admin, crew denial, auth, purchase flows and read-only synchronization, merge the PR and set the same key in Production (use `--env production` or dashboard). Do not alter source D1 schema.

### PO Tracker
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/nmfaizal10/hasani-po-tracker.git po-iam
cd .\po-iam
# Transfer the existing verified .env.local securely from your own working copy; never commit it.
npm ci
if ($LASTEXITCODE -ne 0) { throw "Dependency install failed" }
node --test tests/*.test.mjs
if ($LASTEXITCODE -ne 0) { throw "PO tests failed" }
npm run build
if ($LASTEXITCODE -ne 0) { throw "PO build failed" }
npx wrangler pages deployment list --project-name hasani-po-tracker
$PoKey | npx wrangler pages secret put IAM_SYNC_KEY --project-name hasani-po-tracker --env preview
npx wrangler pages deploy out --project-name hasani-po-tracker --branch iam-v1-readonly
```
The source UI pins the production Pages function host, so preview UI-to-relay end-to-end requires a controlled staging build pointing at the preview function (do not commit the staging substitution); production verify after successful preview relay and normal app build. Existing CORS proxy is unchanged. Verify no-auth/ordinary account denied, HQ roster list succeeds with no redirects, scanner, ARMS, branch and business functionality. Then set production secret, deploy from merged main with `--branch main`. Never use an invalid token as evidence of a verified live roster.

### Payroll
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/wajisumiliya/hasanipayroll.git payroll-iam
cd .\payroll-iam\backend
npm ci
if ($LASTEXITCODE -ne 0) { throw "Dependency install failed" }
node --test test/iam-sync.test.js
if ($LASTEXITCODE -ne 0) { throw "Payroll relay test failed" }
node --check src/server.js
if ($LASTEXITCODE -ne 0) { throw "Payroll server syntax failed" }
cd ..
flutter pub get
if ($LASTEXITCODE -ne 0) { throw "Flutter dependency install failed" }
flutter analyze
if ($LASTEXITCODE -ne 0) { throw "Flutter analyze failed" }
flutter test
if ($LASTEXITCODE -ne 0) { throw "Flutter tests failed" }
flutter build web --release
if ($LASTEXITCODE -ne 0) { throw "Flutter build failed" }
```
Use the existing Render service deployment configuration for backend and existing Flutter hosting workflow. Set server-only IAM_SYNC_KEY equal to the IAM Payroll key in Render Dashboard, not Flutter environment. Use staging or controlled preview, preserve Neon URL/JWT keys/settings. Confirm normal unscoped Super Admin sync works and employee, branch, scoped/reviewer/admin denials. Preserve existing Render environment. Do not run migrations or password commands. Only then merge and deploy backend + frontend via the existing release procedure. No Render CLI token required. Clear shell secrets after configuration:
```powershell
Remove-Variable SchoolKey,PoKey,PayrollKey -ErrorAction SilentlyContinue
```

## Proof and rollback
1. IAM app should list 8 apps and historical baseline immediately after MFA. App login remains unchanged.
2. Import each application from the existing audit register: JSON array of objects with exactly `username`, `name`, `role`, `branch`, `active`. Unknown username can be empty if display name is known; unknown status is null. Skip accounts with neither identifier, never manufacture usernames or pass imported identity placeholders as verified. Keep import source and date noted externally; the shown capture date is import time. Do not upload the password-verification workbook itself or include any credentials. Example: `[{"username":"example@example.invalid","name":"Example","role":"admin","branch":"","active":true}]`. This is an example, not a real account.
3. Generate a sync code on protected IAM, open the corresponding app with an authorized administrator, and select Synchronize IAM roster in user-management. Paste only the short-lived code. Refresh IAM; compare count, identities, roles, disabled status and branch assignments with the native user-management display. Check that import remains intact. Inactive account sign-in tests should remain under the source's documented authorized workflow, not IAM.
4. Try the same code again, wrong app code, expired code, nonadmin user, cross-origin calls and denied MFA: all fail. Confirm no app DB change, password reset, creation, deletion or branch permission edit. Review audit and Render/Cloudflare logs with sensitive headers hidden. Test Excel and Print/PDF.
5. Roll back if any check fails: first disable corresponding IAM relay key. Then roll back source deployment (Pages dashboard: Deployments > last good production deployment > Roll back; Render dashboard: Deploys > last good deploy > Rollback). Redeploy an exact last-good checkout if your hosting method lacks dashboard rollback. Do not drop existing app databases or IAM D1; export confidential snapshot only through secure authorized workflow.
```powershell
cd C:\Hasani-Presence\one-iam\iam
npx wrangler secret delete SYNC_SCHOOL_KEY
npx wrangler secret delete SYNC_PO_KEY
npx wrangler secret delete SYNC_PAYROLL_KEY
npx wrangler deployments list
# If previous IAM version exists:
npx wrangler rollback <LAST_GOOD_IAM_VERSION_ID>
# Initial IAM release: disable its custom domain route in Cloudflare dashboard;
# retain D1 for authorized audit/retention. Do not touch main portal, other Workers or Render DB.
```
To roll back code after merge, use a new branch and `git revert <IAM_COMMIT_SHA>` (or `git revert -m 1 <MERGE_COMMIT_SHA>` if merge commit), then PR review; do not force-push or reset main. Preview deployments can simply be left unused or removed through the hosting dashboard.

## Verification scope
Dependency-free Worker source syntax and static asset checks plus Node tests use in-memory SQLite for D1 SQL and synthetic signed RSA JWTs. Source relay tests use mocked upstream requests. They do not constitute deployed Access, remote D1, Pages/Render, production API or full application build verification. Perform all gates above before merging source changes and using production roster data.
