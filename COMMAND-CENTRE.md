# Hasani Operations Command Centre

## Deployment

The existing monitor link at /live-users.html now opens the command centre after the existing Super Admin password. /command-tv.html is a separate public, aggregate-only status display. Deploy the existing Render API and portal from the same main commit; no new external services or secrets are required. Existing app routes, logos, legacy monitor/TV and Android app are unchanged. On API startup the new tables are created automatically. First route checks start after five seconds; samples are taken every five minutes. Usage peaks accumulate from this release onward. Manual checks from the existing admin check endpoint also trigger a command centre check.

## Data and permissions

- The named monitor keeps its 15-minute read-only token and 5-second refresh. Its identity policy is unchanged: verified account labels, names and coarse device categories expire from view and are cleared after 24 hours of inactivity.
- Health is public HTTP reachability of the eight fixed Hasani One routes. It is not a full application API, database, permission or functional test. Workspace API database response only is measured separately. TLS certificate expiry is obtained through the validated HTTPS connection to hasanione.com. Reachable checks in the last 24 hours are not continuous uptime. Missing or old checks are 'not checked', not proof of an outage.
- Usage analytics show portal launch counts and application-level five-minute sampled peaks. Daily peaks and health samples are retained for 30 days. Only aggregate counts are kept in the new usage table. Device counts are computed live, not stored as a historical device or identity trail. Named data is not exported to the public TV view.
- Alerts and confirmed outage/recovery history are shown only in the admin health view, per owner preference. No external destinations. Recovered incidents are retained for 30 days.
- The existing separate full administrator login retains app management and announcements. No application access is blocked or forced logout triggered by this release.

## Branch aggregate publisher contract

Approved scope: aggregate branch labels and counts only, sent to the existing Hasani API. No employee-to-branch links, user IDs, names, raw IPs, or individual events. The audited deployment has source publishers for PO, School and Payroll. Order, Uniform, Fleet and Assets require a separately verified source-side publisher. Quotation is a single-reader application, and its branch reports are rejected for privacy. Individual presence payloads remain unchanged.

POST https://hasani-workspace-api.onrender.com/api/command/branch-snapshot

Authenticate server-to-server using that app's existing WORKSPACE_PRESENCE_KEY in the Authorization: Bearer header. Never expose the key to a browser or Android client. JSON payload example (illustrative aggregate only):

```json
{"app_id":"00000000-0000-4000-8000-000000000001","sampled_at":"2026-12-17T04:00:00.000Z","branches":[{"branch":"HQ","active_accounts":5},{"branch":"Sungai Petani","active_accounts":0}]}
```

A publisher must send a complete snapshot of distinct currently active application accounts by branch, deduplicated and checked against authoritative local account and branch data; the window is 90 seconds. Periodic publishers should report at least every 60 seconds, including a zero only when the source has independently counted zero active accounts. Event-driven sources cannot prove a zero after their last heartbeat. The API replaces the previous snapshot; small nonzero counts (1–2) are stored and displayed as suppressed, and reports older than 90 seconds are unavailable in the UI. Old snapshots are deleted after 24 hours. No employee identifiers are accepted by the new endpoint. No individual events or branch fields should be sent to the existing named presence endpoint. Use only actual business branch labels.

### Current deployment (no Supabase administrator or schema changes)

Deploy the existing Workspace API and portal static site first, then School Purchase
Pages and the Payroll backend. Use existing secrets, not new browser credentials.
Do not apply migrations, run Supabase pushes, or redeploy Supabase functions.
School uses the already-installed D1 session activity fields; failed aggregate
relays release only their own publisher claim and retry on a later heartbeat.
Payroll checks existing private reporting storage without creating or altering it,
retries initialization if unavailable, and publishes every 30 seconds when running.
Safe diagnostic messages omit SQL errors, tokens, account labels and branch data.
PO Tracker's existing Edge publisher is unchanged; authenticated activity is required
for fresh reports. Asset already attempts an optional branch-only Edge relay, but
its deployed migration, secrets and branch assignments cannot be verified here.
Order and Uniform optional branch relay is disabled by default; Fleet direct presence
does not fetch branch assignments. Do not turn them on without verified source access.
Quotation branch reporting is deliberately blocked, even with an existing publisher key.

Dashboard states:
- Fresh: accepted current aggregate from a recognized source with its configured key.
- Report expired: previous retained snapshot is outside the 90-second window.
- Awaiting report: no retained snapshot for an expected, configured source.
- Publisher not configured: expected source lacks a valid application-specific key.
- Branch reporting unavailable: single-reader privacy restriction or unverified source.
A fresh independently authenticated aggregate may establish reporting for an otherwise
unverified source (except Quotation). The absence of a report never means zero.
After the existing 24-hour retention expires, no report is retained and the dashboard
does not claim that a source has never reported. The existing display threshold of
three accounts and access restrictions remain unchanged.
