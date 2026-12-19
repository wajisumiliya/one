# HASANI ONE IAM V1.0 — Render / PostgreSQL — read-only release candidate

## Architecture and security boundary
- **Existing Render API**: https://hasani-workspace-api.onrender.com/iam/ (fixed HTTPS host, isolated Express route). Retain the existing Render service, build/start commands, database URL, SSL settings, CORS, presence API, JWT secret and current administrator account. IAM is within `api/iam`, safe for Render Root Directory `api`.
- **Existing PostgreSQL**: additive schema `hasani_iam` only; existing tables and application databases are untouched. Startup of the old service remains independent of IAM. On the first request with all IAM authentication configuration present, the IAM route initializes only its isolated schema; the database role needs CREATE SCHEMA permission. Schema creation or connector failure does not block existing routes. No Cloudflare D1, Workers, Access or custom IAM DNS hostname needed for the central workspace.
- IAM has **one dedicated Super Admin identity** for this release (email, 16+ character password, authenticator-generated TOTP MFA). This is separate from portal and application authentication. Password is scrypt-hashed with a random salt, only the hash is placed in the Render secret environment. Authenticator secret is server-only. Six-digit RFC 6238 SHA-1 TOTP, 30-second step, +/- one step tolerance with DB-backed one-time code replay protection across instances. No recovery bypass. Eight attempts per 15-minute window across all instances; a malicious caller could temporarily lock IAM sign-in. Use Render monitoring and appropriate network rate limits. Secure HttpOnly SameSite=Strict cookie restricted to /iam; opaque random session ID stored only as digest, 60 minute expiry, logout revokes it; rotation of IAM credentials invalidates old sessions. No passwords or application tokens logged or retained.
- Public-facing login only; registry and exports require a valid MFA session. Origin checks on all browser writes; exact Render hostname; no browser CORS access to relay endpoints. Per-app server-only random key plus 5-minute single-use central ticket, validated and consumed transactionally with the new snapshot. No application tokens reach the Render IAM service. All existing app passwords, user roles, branch permissions and sign-in systems stay unchanged. No Supabase access or migrations. No central mutation endpoints exist.
- Main repository is public. Never add identity data, passwords, app tokens, environment files, relay keys, authenticator key or database URL to Git. Report sources remain separate: imported audit and live roster snapshot. Existing presence is current activity, not account total or login history. XLSX uses literal data cells; PDF via browser Print / Save as PDF.
- Audit history is application-level and not WORM storage. Central IAM records successful MFA login, failed auth/replay, logout, import/read/export/sync events. Keep Render and PostgreSQL environment access restricted, and establish company retention policy.
- Owner-reported historical baseline: 8 applications, 285 registered accounts, 17 administrators, 264 active, 21 inactive as of 19 Dec 2026; not independent source verification or unique people. Three connectors built; all require production proof. Remaining five apps have registry/audit import and existing presence, but no verified minimal live roster endpoint.

## Inspect source capability before enabling any changes

| App | Read-only integration | Existing native capabilities (not centrally enabled) |
|---|---|---|
| School Purchase | New D1 source-side admin-cookie roster projection, signed relay to Render IAM | Native account create/edit/status/password/branch, last-admin guard |
| PO Tracker | Existing HQ-only list action called by new narrow Pages relay | Native create/update, password, status, privileges, branch |
| Order System | Registry/audit import/presence; direct RLS query completeness not verified | Native staff/branch |
| Uniform Tracker | Registry/audit import/presence; bootstrap contains business records | Native HQ staff, branch, privilege workflows |
| Quotation | Registry/audit import/presence; one owner-reported reader, no full roster API | Native own-password change |
| Fleet Care | Registry/audit import/presence; existing snapshot contains fleet business records | Native ADMIN creation, status, reset, last-admin protection |
| Company Asset System | Registry/audit import/presence; complete deployed profile RLS not verified | Native staff creation/reset/role/status |
| Payroll | New Neon source-side unscoped Super Admin-only roster relay | Native owner admin permissions and session revocation |

PO existing roster list is not a provider-wide Auth directory; missing emails and obvious 1000-row limit are rejected. Source profile counts and completeness must be compared with source-authorized native user lists. All management operations remain disabled until read-only production verification and a separate mutation authorization review.

## 1. Windows PowerShell 5.1 — prepare central repo

Use a fresh folder; existing application checkouts are untouched:
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/wajisumiliya/one.git one-iam-render
cd .\one-iam-render\api\iam
npm run build
if ($LASTEXITCODE -ne 0) { throw "IAM build check failed" }
npm test
if ($LASTEXITCODE -ne 0) { throw "IAM tests failed" }
cd ..
npm install --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "Render API dependencies failed" }
npm run check
if ($LASTEXITCODE -ne 0) { throw "Render API check failed" }
node --test *.test.js
if ($LASTEXITCODE -ne 0) { throw "Existing API tests failed" }
```
Use Node 22+ for the test suite and retain the configured Render Node version (Node 20+ supported by current API). No new production npm dependency.

## 2. Create central IAM administrator credentials locally
In `C:\Hasani-Presence\one-iam-render\api\iam`, enter your intended administrator email and a **new**, strong IAM password. Do not use/collect an existing app password and do not paste the output into ChatGPT.
```powershell
cd C:\Hasani-Presence\one-iam-render\api\iam
$Email = Read-Host "IAM administrator email"
$Secure = Read-Host "New IAM password (16+ characters)" -AsSecureString
$Bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secure)
$OldEncoding = $OutputEncoding
try {
  $OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  [Runtime.InteropServices.Marshal]::PtrToStringBSTR($Bstr) | node .\setup-admin.mjs $Email
  if ($LASTEXITCODE -ne 0) { throw "IAM credential generation failed" }
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
  $OutputEncoding = $OldEncoding
  Remove-Variable Secure,Bstr,OldEncoding -ErrorAction SilentlyContinue
}
```
The script prints **only** email, scrypt hash and a random authenticator secret to your local terminal. Add them directly to the existing Hasani Workspace API Render service's Environment tab:
- `IAM_ADMIN_EMAIL`
- `IAM_PASSWORD_HASH`
- `IAM_TOTP_SECRET`
- `IAM_ENABLED` = `true` (enable only after configuration and preview/validation)
Register the authenticator secret in your trusted authenticator: time-based, 6 digits, 30 seconds, SHA-1. Store backup securely in a password manager. Regenerate credentials to recover; no bypass or app-password changes.

## 3. Render deployment
1. In Render Dashboard select the existing Hasani Workspace API service (`hasani-workspace-api.onrender.com`), inspect its repository `wajisumiliya/one` and production deployment ID. Keep its existing root folder, Node build/start settings, DATABASE_URL and all other environment variables.
2. Review draft PR and local tests. Prefer controlled staging/preview if supported. The source endpoint is intentionally pinned to the production hostname, so test a staging host only with a separate controlled config and **no real roster**. Do not switch the existing production service to an unreviewed branch. After tests/review, merge central PR; deploy latest main in Render with IAM disabled initially. Verify the existing portal and presence endpoints. Then set IAM variables, enable, redeploy.
3. Navigate manually to https://hasani-workspace-api.onrender.com/iam/ . Ensure unauthorized API requests return 401/503, cross-origin login/write fails, wrong MFA fails, correct MFA succeeds, same authenticator code cannot be reused, logout revokes session, and application presence still works.
4. The database schema creates only `hasani_iam` on the first configured request; check IAM loads. If permission denied, disable IAM and have the authorized PostgreSQL owner provision the isolated schema via the supplied migration. Do not edit existing tables.
5. Import the privately delivered eight JSON files from the previous audit register, after verifying MFA and access. The current source archive contains 63 individual historical entries, while 222 Payroll non-admin identities have not been transcribed. Blank usernames are display-only; no passwords/tokens. Keep import files out of GitHub.

## 4. Source live connector preparation

Generate three independent server-only relay keys in PowerShell; don't print or paste into chat. Place matching keys in the Render central service environment named `SYNC_SCHOOL_KEY`, `SYNC_PO_KEY`, `SYNC_PAYROLL_KEY`. Place each matching key in only the corresponding source app's `IAM_SYNC_KEY` secret. Use a password manager to transfer the values securely; this function creates them locally.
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
# Save each value to the proper Render or Cloudflare source secret using authorized tools;
# never print to a transcript or save to Git. Use your secure password manager.
```
Cloudflare is only for existing **source** Pages projects, not Hasani One IAM.

### School Purchase (existing Pages app)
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
if ($LASTEXITCODE -ne 0) { throw "Pages Function build failed" }
npx wrangler pages deployment list --project-name hasani-school-purchase
$SchoolKey | npx wrangler pages secret put IAM_SYNC_KEY --project-name hasani-school-purchase --env preview
npx wrangler pages deploy dist --project-name hasani-school-purchase --branch iam-v1-readonly
```
Git-connected Pages may build its preview directly from the branch. Verify admin/crew denials and roster sync, purchase features and branch scopes, then review/merge and configure production secret through Pages dashboard or Wrangler. Preserve existing D1 binding and database.

### PO Tracker (existing Pages app)
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/nmfaizal10/hasani-po-tracker.git po-iam
cd .\po-iam
# Securely transfer your existing .env.local; do not commit it.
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
Preview function test before merge; UI pins the production Pages function host, so preview UI requires a staging-only substitution and no real secrets/data. Preserve existing hbpo-user-admin proxy, scanner, ARMS and branch permissions. After review and tests, configure production source key and deploy from merged main.

### Payroll (existing Render backend + Flutter)
```powershell
cd C:\Hasani-Presence
git clone -b iam-v1-readonly https://github.com/wajisumiliya/hasanipayroll.git payroll-iam
cd .\payroll-iam\backend
npm ci
if ($LASTEXITCODE -ne 0) { throw "Dependency install failed" }
node --test test/iam-sync.test.js
if ($LASTEXITCODE -ne 0) { throw "Payroll relay test failed" }
node --check src/server.js
if ($LASTEXITCODE -ne 0) { throw "Server syntax failed" }
cd ..
flutter pub get
flutter analyze
if ($LASTEXITCODE -ne 0) { throw "Flutter analyze failed" }
flutter test
if ($LASTEXITCODE -ne 0) { throw "Flutter tests failed" }
flutter build web --release
if ($LASTEXITCODE -ne 0) { throw "Flutter build failed" }
```
Set IAM_SYNC_KEY in the existing Payroll Render backend only. Preserve Neon and JWT configuration. Verify native owner-only route, employee/branch/scoped admin denial, UI and business operations; deploy approved backend+frontend from main using the existing Render/Flutter release process. No migration or password changes.
```powershell
Remove-Variable SchoolKey,PoKey,PayrollKey -ErrorAction SilentlyContinue
```

## 5. Verify and rollback
- From MFA-protected IAM generate app-specific sync code, open source with existing authorized administrator session, choose Synchronize IAM roster, enter only the code. Compare exact source count, administrator roles, status and branches, confirm source is live not import, test replay, expiry, wrong app and branch/ordinary-user denial. Never reset existing passwords or enable mutation.
- For immediate central rollback, set `IAM_ENABLED=false` in existing Render service and deploy. Remove `SYNC_SCHOOL_KEY`, `SYNC_PO_KEY`, `SYNC_PAYROLL_KEY` to disable relays. Keep the existing Render service and PostgreSQL unchanged. If needed, Render dashboard > Deploys > last known-good deployment > Rollback. Source Pages rollback via their existing deployment dashboards; Payroll Render rollback from its last known-good backend/frontend. Do not delete IAM tables unless authorized separately. Existing historical IAM records remain isolated.
- After merge, revert the IAM commit or merge via a new Git branch and review; do not force-push/reset production main.
- Locally verified: Node syntax/build checks, 10 central security/behavior tests (mock store/SQL transaction assertions, not running real PostgreSQL), 6 source relay tests. Requires real Render/PostgreSQL staging and full original source builds before merge. No deployment executed from this workspace.
