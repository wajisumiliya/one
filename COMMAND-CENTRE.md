# Hasani Operations Command Centre

## Deployment

The existing monitor link at /live-users.html now opens the command centre after the existing Super Admin password. /command-tv.html is a separate public, aggregate-only status display. Deploy the existing Render API and portal from the same main commit; no new external services or secrets are required. Existing app routes, logos, legacy monitor/TV and Android app are unchanged. On API startup the new tables are created automatically. First route checks start after five seconds; samples are taken every five minutes. Usage peaks accumulate from this release onward. Manual checks from the existing admin check endpoint also trigger a command centre check.

## Data and permissions

- The named monitor keeps its 15-minute read-only token and 5-second refresh. Its identity policy is unchanged: verified account labels, names and coarse device categories expire from view and are cleared after 24 hours of inactivity.
- Health is public HTTP reachability of the eight fixed Hasani One routes. It is not a full application API, database, permission or functional test. Workspace API database response only is measured separately. TLS certificate expiry is obtained through the validated HTTPS connection to hasanione.com. Reachable checks in the last 24 hours are not continuous uptime. Missing or old checks are 'not checked', not proof of an outage.
- Usage analytics show portal launch counts and application-level five-minute sampled peaks. Daily peaks and health samples are retained for 30 days. Only aggregate counts are kept in the new usage table. Device counts are computed live, not stored as a historical device or identity trail. Named data is not exported to the public TV view.
- Alerts are shown in the admin health view; no email, WhatsApp, push notifications or external destination are configured.
- The existing separate full administrator login retains app management and announcements. No application access is blocked or forced logout triggered by this release.

## Branch aggregate publisher contract

Approved scope: aggregate branch labels and counts only, sent to the existing Hasani API. No employee-to-branch links, user IDs, names, raw IPs, or individual events. This release provides the receiving interface and an explicit 'Awaiting integration' state; each app still needs a verified **server-side** aggregate count source before activating the feed. Existing individual presence reporters are not a count source and must not be modified to append branch fields.

POST https://hasani-workspace-api.onrender.com/api/command/branch-snapshot

Authenticate server-to-server using that app's existing WORKSPACE_PRESENCE_KEY in the Authorization: Bearer header. Never expose the key to a browser or Android client. JSON payload example (illustrative aggregate only):

```json
{"app_id":"00000000-0000-4000-8000-000000000001","branches":[{"branch":"HQ","active_accounts":5},{"branch":"Sungai Petani","active_accounts":0}]}
```

A publisher must send a complete snapshot of distinct currently active application accounts by branch, deduplicated and checked against authoritative local account and branch data; the window is 90 seconds. Send at least every 60 seconds, including a zero report when no accounts are active. The API replaces the previous snapshot; small nonzero counts (1–2) are stored and displayed as suppressed, and reports older than 90 seconds are unavailable in the UI. Old snapshots are deleted after 24 hours. No employee identifiers are accepted by the new endpoint. No individual events or branch fields should be sent to the existing named presence endpoint. Use only actual business branch labels.

The central service does not have branch membership or aggregate presence sources for the eight applications at present. Do not display synthetic counts or infer branches from account names.
