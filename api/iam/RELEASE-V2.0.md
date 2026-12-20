# IAM V2.0 — Controlled Account Management, phase 1

Source review: 20 December 2026. Central IAM is still read-only for source account mutations. The dashboard identifies source-code-reviewed native management operations and provides an audited route to the fixed application homepage. The operator must use the source's existing administrator credentials/session and navigate to its native user management interface. No passwords, tokens, source identifiers, or mutation payloads are sent by IAM. Source runtime deployment and production operation are not certified.

## Source evidence (main branch tree and reviewed paths)

| Application | Tree SHA | Evidence | Limitation |
|---|---|---|---|
| Payroll | 3636f88c1605d9d0f7a2c89f610e99b8aa868ff6 | backend/src/admin-management.js, backend/src/admin-permissions.js, backend/src/iam-sync.js | Owner-only management of eligible non-super-admin admins; no employee/global role interface approved. Branch scope is operational permissions. |
| School Purchase | 4674c72ad857b7a2ba7cc8309d7981d247ae94d4 | functions/api/[[path]].js, functions/_lib/iam-sync.js | Admin-only D1 create/update/enable/disable, password via update, branch validation, no existing-role changes or standalone revoke. |
| PO Tracker | 5956d06c1c1b6d0b0441b792e0770a76d1055cbf | functions/api/hbpo-user-admin.js, supabase/functions/hbpo-user-admin/index.ts | Active HQ bearer session; complete profile update includes permissions and branch memberships, not atomic across Auth/profile/memberships. No standalone revoke. |
| Order System | a2890082e6e4005db375f3a8147450d6fa298f2a | src/main.jsx, src/dataApi.js, supabase/functions/hb-order-data/index.ts | UI calls manage-staff-users but its authorization implementation is absent from reviewed tree; all source operations unverified. |
| Uniform Tracker | c9036b13af67e29fab0b142d383d1368796c7b2d | supabase/functions/admin-users/index.ts | HQ checks, create branch staff only, updates subject to existing app_mutate RPC, password update separate. |
| Quotation | d428eb37882cef8b1f4d0c542e1cfd90308b776d | worker.mjs, src/private-lookup.mjs | No account mutation handler found. |
| Fleet Care | 381d1b186bf16e0b3f677640ded799eff35b73da | supabase/functions/hbfleet-users/index.ts | Active Admin with password changed; profile RPC, account locks and last-admin protections; branch/session operations not verified. |
| Company Asset System | 006f023ad70d8767ed2dc5c8e95b582358c0f73a | supabase/functions/manage-staff/handler.mjs, supabase/functions/manage-staff/index.ts, src/app/access-settings.tsx | Active Super Admin create and non-Super Admin reset verified in handler; separate profile RLS updates not certified. |

## Security contract

- Existing central MFA, session checks, same-origin enforcement, rate guard and read-only rules remain intact.
- No mutation proxy or service-role credentials, no schema changes, no source deployment or Supabase changes.
- The only new POST route is /iam/api/management/launch. It accepts exactly app and action, checks the authenticated IAM session and origin, checks the reviewed source capability, records navigation intent via existing IAM audit storage, and returns the fixed catalog URL. It does not indicate account-change success.
- Unsupported actions remain locked; actual source authentication, scope, and permissions are unchanged. The central MFA session authorizes navigation, not source mutations. Native operations may not have source MFA.
- Before central mutations can be enabled, implement and verify a source-authorized operation-specific protocol with fresh source authorization, target/role/branch validation, replay protection, explicit central step-up MFA, operation outcome logging, and production tests. Existing roster sync keys are read-only and must never be repurposed as mutation credentials.

## Verification and deployment

Run npm test and npm run build in api/iam. Deploy only after successful tests. Verify the dashboard matrix and one navigation to a known source, without changing any production accounts. Confirm the audit event is navigation only. Roll back by reverting the release commit on the same branch.
