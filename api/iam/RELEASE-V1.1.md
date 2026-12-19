# Hasani One IAM V1.1 release checklist (2026-12-19)

## Release state
Central branch `iam-v1.1-registry` (PR #6), School Purchase and PO Tracker `iam-v1.1-readonly` (PRs #8 and #4 respectively), Payroll `iam-v1-readonly` (PR #231). All four were mergeable drafts at inspection. School #7 and PO #3 are superseded by the rebased branches; do not merge both versions.

Central IAM still runs on existing Render PostgreSQL. No database migration, MFA/config change, or source authentication change in this release. Account mutations remain disabled. Local IAM build and 11 tests, plus 7 focused source relay tests passed; actual PostgreSQL, full source builds and live user authorization/snapshot tests remain required before releasing. No production deployment performed.

## Remaining sources (investigated only)
- Order: existing admin-only native profile access must be proven complete and RLS-covered; do not forward branch-only or fallback dataset.
- Uniform: admin-users existing endpoint performs provisioning/password changes; no read-only roster operation there. Bootstrap contains stock and non-roster data.
- Quotation: native private session verification, owner reports one account; no complete authorized roster API established.
- Fleet: existing fleet_snapshot includes non-roster business records; existing user function manages users; no dedicated verified minimal list.
- Assets: manage-staff enforces native Super Admin authorization, but existing permissions/full profile listing and deployed RLS need proof.
Never modify Supabase or use service-role credentials to fill these gaps.

## Historical records
Private audit archive (Library) contains 63 individual rows validated by IAM. Baseline is 285/17/264/21; Payroll only five admins named, 222 records missing. Import via MFA-protected Account registry, select app and matching JSON from ZIP, separately for each of eight sources. No real identity data belongs in Git. Historical counts are not live. Verify 63 imported records and eight imported snapshots, then synchronize one app at a time.

## Windows PowerShell review builds
Use fresh directories to preserve existing local changes. Central:
```powershell
cd C:\Hasani-Presence
git clone --branch iam-v1.1-registry https://github.com/wajisumiliya/one.git one-iam-v11
cd .\one-iam-v11\api\iam
npm run build
if ($LASTEXITCODE -ne 0) { throw "IAM build failed" }
npm test
if ($LASTEXITCODE -ne 0) { throw "IAM test failed" }
cd ..
npm install --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw "API install failed" }
npm run check
if ($LASTEXITCODE -ne 0) { throw "API check failed" }
node --test *.test.js
if ($LASTEXITCODE -ne 0) { throw "API tests failed" }
```
For School, PO and Payroll follow existing README build sequences, replacing branch names with the above. Use existing private environment file for PO (never commit it). Preview only with synthetic data and staging secrets; PO UI pins production Pages relay host, so do not use preview UI against production with real accounts. After review and merge, build merged main and use the existing deployment mechanism. Central Render root remains api, build npm install, start npm start. School Pages dist; PO Pages out; Payroll existing Render backend and Flutter web deploy.

Before live sync, generate independent 32-byte random relay keys and save each in matching central Render SYNC_SCHOOL_KEY / SYNC_PO_KEY / SYNC_PAYROLL_KEY and source IAM_SYNC_KEY. Never put these in Git, logs or chat. Keep all existing credentials and environment values. Only configure the next tested connector. In IAM choose Sync roster; source administrator signs into existing app and uses Synchronize IAM roster with the 5-minute single-use ticket. Reject cross-app, reused or expired codes, unauthenticated/scoped users; reconcile exact counts and branch/status with native roster. No account mutation.

## Rollback
Disable only the failing connector by removing its matching key from central Render and source environment, then redeploy. For central release rollback use previous known-good Render deployment. If necessary set IAM_ENABLED=false and redeploy (central IAM only). Existing PostgreSQL schema and historical rows remain. School/PO restore known-good Cloudflare Pages production deployments; Payroll restore known-good existing backend and frontend releases. Revert merged PR via reviewed branch, no force push or deletion. Do not reset passwords or delete IAM data.
