// Public source: aggregate audit baseline only. No employee identities or credentials.
const row = (id,name,path,presence,repo,total,admins,active,reason,connector=null)=>Object.freeze({
 id,name,url:'https://www.hasanione.com'+path,presence:'00000000-0000-4000-8000-'+String(presence).padStart(12,'0'),
 repo,total,admins,active,inactive:total-active,reason,connector
});
export const APPS = Object.freeze([
 row('school','School Purchase','/school/',2,'nmfaizal10/hasani-school-purchase',11,2,11,'D1 admin-session roster relay','SCHOOL'),
 row('po','PO Tracker','/po',1,'nmfaizal10/hasani-po-tracker',20,2,20,'HQ-only existing list action via Pages relay','PO'),
 row('order','Order System','/order',4,'nmfaizal10/hborder',11,1,11,'Admin profile query exists; source deployment and full RLS coverage unverified','ORDER'),
 row('uniform','Uniform Tracker','/uniform',5,'nmfaizal10/hbuni',6,1,6,'Admin bootstrap includes stock and business data; dedicated minimal roster not verified','UNIFORM'),
 row('quotation','Quotation','/quotation/',3,'nmfaizal10/hb-quotation',1,1,1,'Single account reported by owner; no authorized full roster API found','QUOTATION'),
 row('fleet','Fleet Care','/fleet/',7,'nmfaizal10/hbfleet',7,3,7,'Fleet snapshot contains business records; no dedicated minimal roster verified','FLEET'),
 row('assets','Company Asset System','/assets',6,'nmfaizal10/hasani-company-asset-system',2,2,2,'Super Admin profile listing requires verified deployment and complete RLS coverage','ASSETS'),
 row('payroll','Payroll','/payroll',8,'wajisumiliya/hasanipayroll',227,5,206,'Neon Super Admin-only roster relay','PAYROLL')
]);
export const BASELINE_DATE='2026-12-19';
export const appById=id=>APPS.find(a=>a.id===id);
export const ADMIN_ROLES=new Set(['admin','administrator','super_admin','super admin','hq_admin','hq admin','support admin']);
export const isAdmin=r=>ADMIN_ROLES.has(r.toLowerCase());
export const actions=Object.freeze(['create','edit','reset-password','activate','deactivate','role','branch','revoke-session']);
