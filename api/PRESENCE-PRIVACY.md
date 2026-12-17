# Named application presence

## Approved scope

The workspace owner explicitly authorized all eight Hasani applications to send authenticated usernames, display names and device categories to **hasani-workspace-api.onrender.com** for Super Admin monitoring, with 24-hour retention (2026-12-17).

- Source: verified, active application accounts only. The existing application-specific key and session checks remain required. Email is used only where it is the application's actual login identifier.
- Destination: the existing Hasani Workspace Render API; no new third-party destination.
- Data: existing application ID/account identifier, readable username or login label, display name if available, and coarse device category; no passwords, payroll amounts, raw user agent, session tokens or device identifiers in the relay payload.
- Access: named records are exposed exclusively by the existing short-lived Super Admin presence session. Public endpoints continue to return aggregates only.
- Retention: names, device category and the observed session start are cleared after 24 hours since last recorded activity by a periodic cleanup. The admin query independently excludes older rows. Anonymous account keys and last activity remain for existing status totals.
- Deployment: deploy the Workspace API first, followed by application backends/Edge Functions. Verify using a designated test account. Older clients may lack a recognizable device category; older records may remain anonymous until activity is reported again.

Authorization to share this limited telemetry is not authorization to collect additional employee information.

## Fleet Care direct verification

Fleet's fixed Supabase tenant is verified with the existing browser publishable key
configured as `FLEET_SUPABASE_PUBLISHABLE_KEY` in Render. The browser sends only the
user's access token in the authorization header to the existing Workspace API;
the token is neither persisted nor echoed. Auth must confirm the authenticated
Fleet login alias and UUID. The existing stable catalog RPC calls
`fleet_private.current_profile()`, which rejects inactive and missing accounts.
A filtered HEAD with an exact count forces evaluation of the scalar result and
requires `Content-Range: 0-0/1`; no catalog body is read or returned. This avoids
retrieving the full fleet snapshot, account directory or vehicle/company data.
If the deployed gateway cannot support this check, fail closed. The active-account
check does not distinguish mandatory password changes (the prior Edge heartbeat
also counted these active accounts). No display name or branch label is retrieved.
The existing hashed ID, login alias, coarse device, and retention policy apply.
The Fleet branch snapshot is service-role-only; no direct branch publisher is added.
