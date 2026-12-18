# Public security header review — 18 December 2026 (MYT)

Scope: unauthenticated read-only GET requests to the eight canonical public Hasani One application entry routes. All returned HTTP 200. Checked actual response headers, not just the source repository. No application data, account credentials, raw response bodies or sensitive values are retained. Results are a point-in-time baseline, not a penetration test.

| Application | Public path | HSTS | nosniff | Enforcing CSP response header |
| --- | --- | --- | --- | --- |
| PO Tracker | /po | Absent | Present | Absent |
| School Purchase | /school/ | Absent | Present | Absent |
| Quotation | /quotation/ | Absent | Present | Absent (HTML meta CSP present) |
| Order System | /order | Absent | Present | Absent |
| Uniform Tracker | /uniform | Absent | Present | Absent |
| Company Asset System | /assets | Absent | Present | Absent |
| Fleet Care | /fleet/ | Absent | Present | Present |
| Hasani Books Payroll | /payroll | Present | Present | Absent |

HTTP requests to the tested www /po path and apex root redirected to HTTPS. The HTTPS portal root and /live-users.html did not return HSTS or CSP. Payroll returned HSTS with max-age=315360000, includeSubDomains and preload. The preload directive alone does not establish browser preload-list membership. HSTS applies to the host, not an individual path; a shorter conflicting max-age header elsewhere on the same host can replace the previously cached policy. All eight responses included nosniff. Uniform also returned X-Frame-Options DENY. Fleet's existing enforced CSP includes script hashes, approved API destinations and restrictive directives; leave it untouched.

## Proposed changes (separate owner approval before production configuration)

1. Do not add another nosniff header: the eight current responses already have it.
2. Identify the actual owner of the public response (the Render static frontend uses external application rewrites; some responses inherit origin headers). Verify the domain and hosting control from the owner's Render dashboard. Do not add blanket Cloudflare transforms to unrelated accounts or domains.
3. HSTS: choose a single consistent HTTPS-host policy after reviewing the existing long Payroll max-age and any other host/subdomain dependencies. Confirm all relevant traffic uses HTTPS with valid certificates and inspect all existing edge/origin configurations. Do not add includeSubDomains or preload by default, shorten an existing policy unintentionally, or claim a shorter policy can undo cached browser HSTS. Test via a preview host first. If the appropriate edge can apply the agreed policy on every final HTTPS response including rewrites, configure it there once and confirm there are no duplicate/conflicting headers. Render static custom header rules are path based; test whether external rewrite responses actually carry the configured header before relying on them.
4. CSP: do not install a generic default-src 'self' across all apps. For each of the seven without enforcing response-header CSP, inventory actual frontend/worker/API dependencies on the deployed build, including external Supabase, Render, static and blob/data usage, file import/export, PWA/service workers, fonts, images, inline scripts/styles, login/reset and session flows. Test a per-app Content-Security-Policy-Report-Only header on a staging/preview host and check browser console during real test-account flows; no remote violation collector is configured. For Quotation, preserve the existing meta enforcement and verify its actual script/style/connect destinations before moving or extending it as a response header. Keep Fleet's existing policy unchanged. Enforce only reviewed app-specific policies once all flows pass; never use permissive wildcard/unsafe-eval simply to remove an advisory.
5. Verify the eight canonical entry responses, login and logout, approved read-only authenticated flows, application API calls, presence, exports/printing and mobile/PWA/kiosk where applicable. Repeat HTTP header probe, monitor workflow and regression tests. Retain warnings where the controls are not yet confirmed. Roll back only the specific configuration changed if a regression is detected. HSTS already cached in browsers cannot instantly be reversed.
6. No production security configuration is modified by this review. No new DB schema, secrets, application changes or Telegram configuration.

## Monitoring enhancement

The existing 38-check report is unchanged in size and layout; the eight security advisory rows now report the precise missing/inactive category (HSTS, nosniff, CSP or combination). HSTS max-age=0 and invalid nosniff are advisories. A report-only or HTML meta CSP does not count as an enforcing HTTP response header. A present CSP header is not proof its policy is strong. Report codes are fixed; raw response values are not retained. Existing generic missing-header reports remain accepted. Deploy the API and frontend from the same reviewed main commit so both understand the expanded reason codes, then rerun the workflow. A scheduled run arriving before the API update may be rejected by the earlier report validator; retry after both services are live.

References:
- https://render.com/docs/static-site-headers
- https://render.com/docs/redirects-rewrites
- https://developers.cloudflare.com/rules/transform/response-header-modification/
- https://developers.cloudflare.com/client-side-security/troubleshooting/
- https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/MIME_types
