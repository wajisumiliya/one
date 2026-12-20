# IAM V2.1 Direct School Purchase management (initial connector)

No navigation from management buttons. The School staff form and operations execute inside IAM. All other direct connectors, administrator creation/updates, role changes and standalone session revocation remain locked. Source admin explicitly delegates authority through production configuration; no source user password or session is stored centrally. The source checks the configured existing active admin and rechecks authorization and target constraints inside the existing D1 guarded transaction. No migrations or direct Supabase changes.

Setup (both repositories must be deployed):
- Generate a unique random 32-byte lowercase hex secret. Never reuse a roster or presence key.
- Render IAM service: IAM_MANAGEMENT_SCHOOL_KEY = generated secret.
- Cloudflare Pages School Purchase production: IAM_MANAGEMENT_KEY = same secret (encrypted secret), IAM_MANAGEMENT_ADMIN_EMAIL = existing active source administrator email explicitly approved to delegate staff-management authority. Existing APP_READ_ONLY setting is honored.
- Remove either management key to disable the connection. Keep all existing IAM, source login, branch and D1 settings intact.
- Deploy current branch to Render and School main to Pages. Verify no mutation via list, then use a disposable staff account if approved; all mutations require a fresh unused MFA code. Live roster remains the separately authorized snapshot, not automatically overwritten.
- Central claim is single-use, payload-bound, expires after 60 seconds and uses namespace management:school in existing isolated ticket table. Audit contains action and result only; no password, authenticator code, bearer secret or nonce. Source success requires matching returned account UUID. Never retry an ambiguous result before refreshing.
- Central uses existing rate guard and TOTP replay row. Source validates target role=staff, active branch, current credential version, and configured active admin. Admin edits are not enabled. Daily operation requires no navigation. Explicit Open app / roster sync controls elsewhere retain original purpose.
- Tests: central npm test and npm run build; School node --test tests/iam-management.test.mjs tests/iam-sync.test.mjs tests/branch-publisher.test.mjs plus full npm test and build in a normal dependency-installed checkout.
