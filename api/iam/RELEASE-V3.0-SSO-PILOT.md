# Hasani One IAM — V3.0 SSO pilot (School Purchase only)

Opt-in, disabled by default. Existing IAM MFA and native application sign-ins remain unchanged.
One existing IAM administrator is explicitly mapped to one existing, active, confirmed,
unbanned School Purchase administrator with no branch restriction. No account creation,
role promotion, shared passwords, Supabase changes or impersonation. The other seven
applications retain their existing sign-ins. This is a dedicated internal code-exchange
protocol, not a general OAuth/OIDC provider.

## Deployment prerequisites

* Deploy the corresponding School Purchase source changes first, with SSO disabled.
  The pilot only uses the canonical https://hasani-school-purchase.pages.dev host.
  The existing reverse-proxy application URL continues its normal login; do not reuse
  SSO cookies or callbacks across hosts.
* Deploy this central branch on Render. Startup creates two additive tables in the
  existing isolated hasani_iam schema; PostgreSQL needs its existing schema permissions.
* Obtain the UUID of the specifically authorized existing School Purchase administrator
  using the application's trusted account administration process. Verify the identity
  mapping and role before enabling. Do not use an arbitrary account ID.
* Generate a NEW cryptographically random 32-byte hex secret, never reuse any existing
  management, roster, presence or account secret. Set it privately on both services;
  do not commit or paste it into chat. Render environment:
  IAM_SSO_SCHOOL_ENABLED=true, IAM_SSO_SCHOOL_KEY, IAM_SSO_SCHOOL_ACCOUNT_ID.
  School Purchase production Cloudflare Pages environment:
  IAM_SSO_ENABLED=true, IAM_SSO_KEY, IAM_SSO_ADMIN_ID (same UUID).
  Restart/redeploy both services as required for environment changes.
* IAM dashboard will show “Single sign-on” for School Purchase after central configuration.
  Sign into IAM with MFA, click Single sign-on, then Continue securely. Verify the correct
  existing source account and scope. Verify native sign-in also works; log out of IAM
  and verify subsequent School Purchase SSO API requests no longer authenticate.
* To roll back, disable BOTH feature flags and redeploy. Existing native sessions remain
  unaffected. No data migration rollback is needed.

## Security boundary

Single-use 60-second grants bound to current IAM session, source mapping and a browser
state/verifier. Source callbacks are fixed. Dedicated server-to-server key authenticates
the exchange and session validation. Source sessions use existing hashed session table,
credential versions and source-side permission checks. SSO sessions cannot change
their own native password. They expire no later than IAM session and each authenticated
source request checks IAM; IAM logout revokes them on subsequent requests, not already
in-flight requests, and does not revoke independent native sessions. IAM outage denies
SSO access; normal source sign-ins do not depend on IAM. If the connector secret or
account mapping rotates, previously linked SSO sessions fail closed.

Local tests exercise HTTP boundaries and SQLite source sessions using synthetic data;
PostgreSQL and actual Cloudflare/Render browser deployment require staging verification.
The remaining applications need individually verified native session handoff or supported
identity federation before their SSO buttons can be enabled.
