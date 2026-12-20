# V2.2 — first verified increment (not full rollout)

This increment retains the existing IAM design, roster, MFA and original application authentication. No other app's database or Supabase configuration is changed.

## Payroll
Set Render IAM environment `IAM_PAYROLL_NATIVE_MANAGEMENT=true` only when the deployment owner has approved inline native Super Admin sign-in. This enables create, edit, reset password, activate, deactivate and revoke sessions for the native API's eligible non-Super Admin administrator accounts. No employee/branch accounts, reserved users, role or operational-scope actions. Payroll's source server remains fully authoritative. The operator supplies existing Payroll Super Admin credentials in the IAM dialog for roster verification and again for the mutation; tokens and credentials remain transient and are never returned to the UI, persisted or logged by the adapter. Each mutation also uses the existing fresh IAM MFA guard. Existing Payroll native login and management API must be deployed and operational. No Payroll source changes required. The source API accepts complete profile updates; these are constructed from a fresh eligible roster but the source does not offer optimistic concurrency. Avoid simultaneous edits of the same account.

## School Purchase
The dialog reports HTTP status and actionable checks instead of treating a configured key as a confirmed live connection. Unknown outcomes disable retry until the form is reopened and refreshed. Existing source authorization and claims are unchanged. Check both production secrets and existing active delegated administrator on HTTP 403/503, or source deployment on HTTP 404. This does not assert a live repair without the actual upstream result.

## Remaining applications
PO Tracker, Uniform Tracker, Fleet Care and Company Asset System have previously reviewed source capabilities but no tested direct connector. Order System and Quotation lack a verified source management handler in the inspected repositories. All remain locked. No automatic live roster re-sync is performed; existing authorized roster workflow remains intact.

## Verification and release
Run npm test and npm run build from api/iam. Production verification still required: deploy central branch to Render, enable Payroll opt-in, verify list with existing authorized Super Admin and School Purchase list. Do not mutate a real account just to test. Source credentials and environment variables must never be committed.
