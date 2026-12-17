# Hasani One automated monitoring

## Architecture and boundaries

The existing Render Command Centre still runs its five-minute public route checks, database SELECT 1, usage samples, TLS expiry checks and 30-day incident history. This change adds independent GitHub-hosted monitoring, not replacement authentication or branch reporting. No SQL migrations, schema edits, Supabase administration, application deployments or production auto-repair are included. Existing Render startup initialization is unchanged.

- Every 15 minutes (GitHub scheduling is best-effort): inspect all eight public Cloudflare/Render portal routes, require successful HTML, reject known portal/error fallback and unexpected redirects, measure response time, and review HSTS, CSP and nosniff headers. This is HTTP smoke testing, not JS rendering or a full business transaction.
- Render API: health/database connectivity, catalogue, aggregate presence, public command status, anonymous rejection by the existing admin endpoint. The new branch metadata endpoint requires a dedicated monitor credential and returns only per-app state, not branch names or employee/account counts.
- Branch checks: PO, School, Order, Uniform and Payroll. Quotation, Assets and Fleet are not branch-scoped for this monitor. Stale or absent event-driven reports are advisories, not failures; no activity is not proof of an outage. Existing source publishers are not changed.
- Authenticated GET session checks: School Purchase and Payroll, only with explicitly configured short-lived dedicated non-admin test account sessions. The other six currently have no minimal approved app-specific session verification configured; shown as unsupported, not passed. Session credentials do not create presence or make business writes. Payroll's existing /api/auth/me may return a data access token; the response is discarded, never logged or retained. Do not use employee/admin accounts, service-role keys or the Super Admin password. This is session verification, not automated login or end-to-end workflows.
- Every push/PR and daily: Node syntax, regression suites, and npm audit of central API production dependency resolution (high/critical findings fail the run). The repo had no API lockfile; the audit resolves current manifest versions with scripts disabled and is not a scan of exact deployed dependencies. Review GitHub security/Dependabot for the other repositories separately. External security header checks are advisory, not penetration tests.
- On failures, retry once; report only final failure. Track newly failed and recovered checks across runs using a bounded Actions cache containing only fixed check IDs and timestamps. Recovery requires a subsequent pass, not a skip. Cache can expire/be evicted and may lose transition history; the existing database-backed route incident history is unaffected.
- Optional Telegram alerts on new failures and recovery, no contents of responses or secrets. GitHub Action failures also appear in Actions; opt into your GitHub Actions email notifications in your GitHub settings. Without Telegram configuration, no external recovery messages are sent.
- The Super Admin Automated tests tab reads the newest report from the Render API with the existing short-lived presence-admin token. Report is validated, memory-only, max age 45 minutes. Render restarts or multiple replicas may temporarily show no report; the next scheduled run restores it. No persistent database storage added. Latest 50 external incident transitions accompany the report. GitHub Actions run history is separate. Public TV and main portal are unchanged.

Repository is public: workflow logs and cache must not contain personal or confidential data. Cache includes generic fixed check IDs/status transitions; GitHub logs show counts only. Secrets are never logged, and HTTP bodies are never persisted. No public issue is created automatically.

## Deployment (Windows PowerShell)

Review and merge the monitoring pull request/branch to main only when approved. Existing Render auto-deploy may deploy upon merge; otherwise manually deploy the same commit to the workspace API and static workspace frontend from the Render Dashboard. Do not redeploy the eight individual apps or any Supabase function. There are no new Cloudflare routes or bindings needed: monitoring checks the existing production URLs.

In a local clone:

```powershell
cd C:\Hasani-Presence\one
git fetch origin
git switch main
git pull --ff-only origin main
node --check api/server.js
node --check command-centre-ui.js
node --test api/*.test.js monitor/*.test.mjs
```

Configure a new 32-byte key (64 hex chars) in Render workspace API service Environment as WORKSPACE_MONITOR_KEY and in GitHub repository Actions secrets with the identical value. Use masked input / a password manager, not source or command history. Example generator:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy it privately to Render Dashboard > workspace API > Environment > WORKSPACE_MONITOR_KEY and GitHub > Settings > Secrets and variables > Actions > New repository secret. Alternatively, with GitHub CLI installed and authenticated:

```powershell
gh auth status
gh secret set WORKSPACE_MONITOR_KEY --repo wajisumiliya/one
gh secret set TELEGRAM_BOT_TOKEN --repo wajisumiliya/one
gh secret set TELEGRAM_CHAT_ID --repo wajisumiliya/one
```

Telegram optional: make your own bot with BotFather, start a private chat with it (or authorize a private operations group), get chat ID through Telegram's official Bot API, configure both secrets. Never send bot tokens here or paste them into repository files. To test alerts safely, use a test environment or mock; do not intentionally break production.

Optional dedicated session credential values:
- SCHOOL_MONITOR_COOKIE: value only (not name) of the existing __Host-hasani_school_purchase_session cookie from a dedicated low-privilege test account. It expires; replace when expired.
- PAYROLL_MONITOR_TOKEN: short-lived bearer token only (no Bearer prefix) from a dedicated low-privilege test account. Confirm the existing API endpoint https://hasaniworkhub.onrender.com/api/auth/me in your deployment before enabling. Replace expired tokens.
- If not available, leave unset; do not create accounts or change permissions solely for testing without owner approval.

After both Render services deploy:

```powershell
Invoke-RestMethod "https://hasani-workspace-api.onrender.com/api/health"
curl.exe -i "https://hasani-workspace-api.onrender.com/api/monitor/branches"
# Expected 401 without key.
gh workflow run workspace-monitor.yml --repo wajisumiliya/one --ref main
gh run list --repo wajisumiliya/one --workflow workspace-monitor.yml --limit 5
gh workflow run workspace-ci.yml --repo wajisumiliya/one --ref main
```

Open https://www.hasanione.com/live-users.html, authenticate as existing Super Admin and select Automated tests. Initial report arrives only after the configured workflow completes and publishes. GitHub scheduling can be delayed, so missing/old reports are explicitly marked unknown/stale. If GitHub Actions are disabled or the workflow has not been merged to main, enable them first.

## Operations and change approval

Health check failures do not run a deploy, rotate credentials, restart a service, change permissions, modify an application, or execute database changes. Review the failed check in Super Admin, check the corresponding Render/Cloudflare logs, reproduce in a safe environment, propose a fix in a separate branch, run tests, and obtain owner approval before merging/deploying. No production business writes are made by this workflow. GitHub repository branch protection and Render manual deployment can enforce this separately; they are not changed here.

Rollback: revert the monitoring commit through a reviewed PR and deploy both Render services from the resulting main commit. Disable the scheduled monitoring workflow if desired. Delete the dedicated WORKSPACE_MONITOR_KEY from GitHub and Render and remove optional test/Telegram secrets. No database rollback is needed.
