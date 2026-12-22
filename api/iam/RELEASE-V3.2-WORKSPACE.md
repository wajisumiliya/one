# Hasani One IAM V3.2 — Unified Administrator Workspace

No Supabase administrator access is required. The central IAM MFA-protected
workspace opens first, with eight application tiles, a native launch option,
a registry shortcut and the existing source-authorized management controls.
School Purchase and Payroll additionally show SSO only if their existing
V3 pilots are explicitly configured; configuration is not proof of live SSO.

Launch URLs are fixed server-side, require a live IAM session and record only
launch intent in the existing IAM audit table. No application credentials,
tokens, or browser sessions are retrieved or transferred by the launcher.
The six Supabase applications retain their native login flows. A valid session
may be reused by the application if it is already present on the destination
origin and meets that application's own security rules. IAM cannot detect
whether those sessions exist. No iframes, cross-origin credential relay, password
vault or Supabase settings are added.

Independent native sessions remain active after IAM sign-out until handled
by their own apps. Linked School/Payroll SSO sessions are governed by those
pilot connectors. Verify the source deployments and exact mapped account
before enabling either pilot; see V3.0 and V3.1 release documentation.

Existing overview, master registry, exports, roster synchronization, security
activity, management capabilities, MFA and isolated database schema are
retained. No new database migration or environment variables are necessary for
the native launcher.

Deployment: update the central existing IAM branch, run npm test and npm run build
from api/iam, then deploy the central Render service from the verified commit.
Do not deploy the School or Payroll pilot branches solely to enable V3.2.
Smoke-test central MFA, all eight native destinations, actual source
authorization, registry, management, and audit entries. Verify normal user
sign-in remains unchanged. Production deployment is separate from this commit.
