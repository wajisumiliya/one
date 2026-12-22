# Hasani One V3.1 — Cross-application administrator SSO

An opt-in extension of V3.0. No new public credentials or direct Supabase changes.
Both source connectors must be deployed and live-verified before enabling them.

| Application | Reviewed native authentication | Status |
|---|---|---|
| School Purchase | Cloudflare D1 sessions and credential versions | V3.0 pilot, unchanged |
| Payroll | Node/Neon native bearer token and live account checks | V3.1 pilot; Flutter build and browser deployment verification required |
| PO Tracker | Supabase SDK and native HQ user-admin function | Native sign-in only; requires identity-provider configuration and RLS review |
| Order System | Supabase password session and branch/profile admission | Native sign-in only; requires identity-provider configuration and RLS review |
| Uniform Tracker | Online Supabase-backed login and HQ/branch scope | Native sign-in only; requires identity-provider configuration and RLS review |
| Quotation | Supabase /auth/v1/user and separate authorized ARMS lookup | Native sign-in only; requires identity-provider configuration and allowlist review |
| Fleet Care | Supabase token endpoint, refresh and native profile scopes | Native sign-in only; requires identity-provider configuration and RLS review |
| Company Asset System | Supabase SDK and protected application role/RLS | Native sign-in only; requires identity-provider configuration and RLS review |

The six Supabase-dependent applications have no verified native handoff from IAM.
Do not store their passwords, generate magic links using a service-role bypass,
share JWT signing secrets, mint fake Supabase sessions, or disable RLS. The supported
next stage is to approve an identity provider that each Supabase project trusts,
and separately test existing user identity/role mapping and data authorization.
An external issuer alone does not automatically establish the existing Supabase user.
Provider configuration requires explicit approval and verified project access.

## Payroll pilot

The exact existing native username of an active unrestricted Payroll Super Admin is
required on both central and source servers. The source verifies current account,
password setup, admin scope, native credential fingerprint and central session on
every SSO-authenticated API call. No direct data API token is issued to SSO sessions.
Native employee, branch, scoped admin, mobile and password logins are unchanged.

Render central environment (default disabled):
- IAM_SSO_PAYROLL_ENABLED=true
- IAM_SSO_PAYROLL_KEY: new unique randomly generated 32-byte hex secret
- IAM_SSO_PAYROLL_ACCOUNT_ID: exact native Payroll username

Payroll backend environment (default disabled):
- IAM_SSO_ENABLED=true
- IAM_SSO_KEY: same unique secret
- IAM_SSO_ADMIN_ID: same exact username

Deploy Payroll backend and web source only after Flutter build, backend and browser
integration checks. Deploy the central IAM branch. Enable only after mapping approval.
Launch from IAM; the web client generates per-tab state/verifier, central grants expire
after 60 seconds, the one-use grant returns in a URL fragment, and the native backend
exchanges it for a restricted-duration native session. The IAM key is never exposed
to the web client. IAM logout invalidates subsequent protected API calls; an outage
fails closed for SSO sessions. Independent existing native sessions are not revoked.
Disable both flags to roll back. No application DB migration is needed.

The source branch is a review pilot, not a verified production release; central local
tests and Payroll isolated source connector tests are not substitutes for full
Flutter/browser and live PostgreSQL integration testing.
