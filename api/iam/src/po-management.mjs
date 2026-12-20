// Uses PO Tracker's ordinary password sign-in and existing HQ administration
// endpoint. Only public publishable key is accepted; no database-admin key,
// direct database writes, arbitrary upstream URL or stored source session.
import {HttpError,matchTotp,readJson} from './security.mjs';
const AUTH='https://kakpeayaqquuwlyxkcdg.supabase.co';
const PAGES='https://hasani-po-tracker.pages.dev';
const PROXY=PAGES+'/api/hbpo-user-admin';
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const email=v=>typeof v==='string'&&v.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
const publishable=v=>typeof v==='string'&&/^sb_publishable_[A-Za-z0-9_-]{20,200}$/.test(v);
export const poActions=Object.freeze(['create']);
export const poConfigured=env=>env.IAM_PO_NATIVE_MANAGEMENT==='true'&&publishable(env.IAM_PO_PUBLISHABLE_KEY);
const fields={list:[],create:['full_name','email','branch_id','password']};
const roles=new Set(['BRANCH_STAFF','BRANCH_MANAGER','HQ_ADMIN']);
function validUser(u){return u&&typeof u.id==='string'&&UUID.test(u.id)&&email(u.email)&&(u.display_name===null||typeof u.display_name==='string')&&roles.has(u.role)&&typeof u.active==='boolean'&&Array.isArray(u.permissions)&&u.permissions.every(v=>typeof v==='string')&&Array.isArray(u.user_branch_access)&&u.user_branch_access.every(v=>v&&typeof v.branch_id==='string'&&UUID.test(v.branch_id));}
export async function executePoManagement(req,env,store,cfg,sessionRef,fetcher=fetch){
 if(!poConfigured(env))throw new HttpError(409,'PO Tracker native management not configured');
 const b=await readJson(req,8192),p=b?.payload,a=p?.action,c=b?.source;
 if(!b||Object.keys(b).sort().join(',')!=='app,code,payload,source'||b.app!=='po'||!p||!Object.hasOwn(fields,a)||Object.keys(p).sort().join(',')!==['action',...fields[a]].sort().join(',')||Object.values(p).some(v=>typeof v!=='string'||v.length>512)||!c||Object.keys(c).sort().join(',')!=='password,username'||!email(c.username)||typeof c.password!=='string'||!c.password||c.password.length>512)throw new HttpError(400,'Invalid PO Tracker management request');
 if(a==='create'&&(!email(p.email)||!p.full_name.trim()||p.full_name.length>120||!UUID.test(p.branch_id)||p.password.length<8||p.password.length>128))throw new HttpError(400,'Enter a name, valid email, active branch and at least eight password characters');
 const now=Date.now(),mutating=a!=='list';
 if(!await store.rate(cfg.email,now))throw new HttpError(429,'Too many authentication attempts; wait 15 minutes');
 if(mutating){const step=matchTotp(cfg.secret,b.code,now);if(step===null||!await store.stepUp(cfg.email,cfg.version,sessionRef,step,now))throw new HttpError(403,'Enter a fresh unused authenticator code');}
 else if(b.code!=='')throw new HttpError(400,'Unexpected code');
 const key=env.IAM_PO_PUBLISHABLE_KEY;
 let token=null,phase='sign-in';
 const call=async(url,method,body,headers)=>{
  const response=await fetcher(url,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...headers},...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw new HttpError(502,'PO Tracker '+phase+' rejected (HTTP '+response.status+'). Check source authorization and deployment.');
  return await readJson(response,1000000);
 };
 const authHeaders=()=>({apikey:key,Authorization:'Bearer '+token});
 const roster=async()=>{
  const r=await call(PROXY,'POST',{action:'list'},{Authorization:'Bearer '+token,Origin:PAGES});
  if(!Array.isArray(r?.users)||r.users.length>=1000||!r.users.every(validUser)||new Set(r.users.map(u=>u.id)).size!==r.users.length)throw new HttpError(502,'Invalid or incomplete PO Tracker roster');
  return r.users;
 };
 try{
  const login=await call(AUTH+'/auth/v1/token?grant_type=password','POST',{email:c.username.trim().toLowerCase(),password:c.password},{apikey:key});
  if(typeof login?.access_token!=='string'||!login.access_token||!UUID.test(login.user?.id||''))throw new HttpError(403,'PO Tracker native sign-in was not verified');
  token=login.access_token;
  // Do not implement a partial MFA flow or bypass a source-authenticator requirement.
  if(login.user.factors!=null&&(!Array.isArray(login.user.factors)||login.user.factors.length))throw new HttpError(403,'Source MFA enrollment requires native verification; direct management is locked for this sign-in');
  phase='authorization';
  const users=await roster();const actor=users.find(u=>u.id===login.user.id);
  if(!actor||actor.role!=='HQ_ADMIN'||actor.active!==true)throw new HttpError(403,'PO Tracker requires an active HQ administrator');
  phase='branches';
  // Existing native UI's authenticated, read-only branch query. No direct writes.
  const branches=await call(AUTH+'/rest/v1/branches?select=id,code,name,active&active=eq.true&order=code','GET',undefined,authHeaders());
  if(!Array.isArray(branches)||branches.length>=1000||!branches.every(x=>x&&UUID.test(x.id||'')&&typeof x.name==='string'&&typeof x.code==='string'&&x.active===true)||new Set(branches.map(x=>x.id)).size!==branches.length)throw new HttpError(502,'Invalid or incomplete PO Tracker branch list');
  const eligible=branches.filter(x=>x.code.trim().toUpperCase()!=='HQ');
  if(!mutating){await store.log(cfg.email,'management_list_verified','po','list');return {accounts:users.map(u=>({id:u.id,full_name:u.display_name||'Unnamed account',email:u.email,is_active:u.active})),branches:eligible.map(x=>({id:x.id,name:x.code+' · '+x.name}))};}
  if(!eligible.some(x=>x.id===p.branch_id)||users.some(u=>u.email.toLowerCase()===p.email.trim().toLowerCase()))throw new HttpError(409,'Branch unavailable or account already exists; refresh source records');
  await store.log(cfg.email,'management_requested','po','create');phase='mutation';
  const address=p.email.trim().toLowerCase(),name=p.full_name.trim();
  const result=await call(PROXY,'POST',{action:'create',email:address,displayName:name,role:'BRANCH_STAFF',permissions:['VIEW_PO','SCAN'],branchIds:[p.branch_id],active:true,password:p.password},{Authorization:'Bearer '+token,Origin:PAGES});
  if(!UUID.test(result?.id||'')||result.email!==address)throw new Error('Unverified create response');
  // The existing source handler is multi-step. Verify every assigned privilege
  // and membership before reporting success; no automatic retry or compensation.
  const saved=(await roster()).find(u=>u.id===result.id);
  if(!saved||saved.email!==address||saved.display_name!==name||saved.role!=='BRANCH_STAFF'||saved.active!==true||saved.permissions.length!==2||!saved.permissions.includes('VIEW_PO')||!saved.permissions.includes('SCAN')||saved.user_branch_access.length!==1||saved.user_branch_access[0].branch_id!==p.branch_id)throw new Error('Unverified account state');
  await store.log(cfg.email,'management_completed','po','create');return {ok:true};
 }catch(e){
  await store.log(cfg.email,phase==='mutation'?'management_outcome_unknown':'management_source_rejected','po',a+' · '+phase);
  if(phase==='mutation')throw new HttpError(502,'PO Tracker creation not verified. Close and refresh the source account list before any retry. An account may already exist.');
  if(e instanceof HttpError)throw e;
  throw new HttpError(502,'PO Tracker source unavailable. Check connection and source authorization.');
 }finally{
  // Only this short-lived IAM-created source session is signed out. Never
  // revoke existing sessions on other devices. No tokens are returned to IAM UI.
  if(token)try{await fetcher(AUTH+'/auth/v1/logout?scope=local',{method:'POST',headers:authHeaders(),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});}catch{}
 }
}
