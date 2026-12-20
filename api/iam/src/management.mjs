// Source-code review only: a source capability is not central authorization.
// No caller-provided URL, credential, target account, or mutation payload is accepted.
import {actions} from './catalog.mjs';
const reviewed = Object.freeze({
 payroll: {role:'Payroll Super Admin',supported:['create','edit','reset-password','activate','deactivate','branch','revoke-session'],scope:'Eligible non-Super Admin administrator accounts only; branch means operational scope, not employee assignment. Reserved accounts excluded.'},
 school: {role:'School Purchase administrator',supported:['create','edit','reset-password','activate','deactivate','branch'],scope:'Existing D1 user administration; no self-management or existing-role changes. Password reset is part of profile update.'},
 po: {role:'Active HQ_ADMIN',supported:['create','edit','reset-password','activate','deactivate','role','branch'],scope:'Existing HQ user management; changes use complete profiles and branch memberships. No independent session revocation verified.'},
 order: {role:'Order administrator',supported:[],scope:'Client calls manage-staff-users; its authorization handler was not available in the reviewed repository. Not verified.'},
 uniform: {role:'HQ administrator',supported:['create','edit','reset-password','activate','deactivate','role','branch'],scope:'Existing admin-users handler; creation limited to branch staff, updates subject to native RPC restrictions.'},
 quotation: {role:'Not verified',supported:[],scope:'No account-management handler found in reviewed quotation worker and private lookup.'},
 fleet: {role:'Active ADMIN with password changed',supported:['create','edit','reset-password','activate','deactivate','role'],scope:'Existing fleet account-management handler; self and last-admin restrictions remain authoritative.'},
 assets: {role:'Active Super Admin',supported:['create','reset-password'],scope:'Existing manage-staff handler verifies creation and non-Super Admin reset. Other profile changes rely on separate RLS and are not approved in this review.'}
});
export function managementCapabilities(appId){
 const entry=Object.hasOwn(reviewed,appId)?reviewed[appId]:null;
 return {role:entry?.role??'Not verified',scope:entry?.scope??'No verified source handler.',
  sourceReview:entry?.supported.length?'source-code-reviewed':'unverified',
  operations:actions.map(action=>({action,centralEnabled:false,sourceAvailable:!!entry?.supported.includes(action)}))};
}
export function canLaunchManagement(appId,action){
 return managementCapabilities(appId).operations.some(o=>o.action===action&&o.sourceAvailable);
}
