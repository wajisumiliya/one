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
