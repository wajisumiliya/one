// Native Payroll authorization is mandatory for every request. No source tokens,
// passwords, employee records or administrator credentials are persisted by IAM.
import {HttpError,matchTotp,readJson} from './security.mjs';
const BASE='https://hasaniworkhub.onrender.com';
const route='/api/administration/admins';
export const payrollActions=Object.freeze(['create','edit','reset-password','activate','deactivate','revoke-session']);
export const payrollConfigured=env=>env.IAM_PAYROLL_NATIVE_MANAGEMENT==='true';
const fields={list:[],create:['username','full_name','email','password'],edit:['user_id','full_name','email'],'reset-password':['user_id','password'],activate:['user_id'],deactivate:['user_id'],'revoke-session':['user_id']};
const username=v=>typeof v==='string'&&/^[a-zA-Z0-9_.@-]{1,120}$/.test(v);
const reserved=new Set(['admin','adminloc','adminfrn','hbreq','account','account@attendance.local']);
const eligible=v=>username(v)&&!reserved.has(v.toLowerCase());
const validAdmin=a=>a&&eligible(a.username)&&typeof a.display_name==='string'&&typeof a.email==='string'&&typeof a.is_active==='boolean';
export async function executePayrollManagement(req,env,store,cfg,sessionRef,fetcher=fetch){
 if(!payrollConfigured(env))throw new HttpError(409,'Payroll native management not configured');
 const b=await readJson(req,8192),p=b?.payload,action=p?.action,c=b?.source;
 if(!b||Object.keys(b).sort().join(',')!=='app,code,payload,source'||b.app!=='payroll'||!p||!Object.hasOwn(fields,action)||Object.keys(p).sort().join(',')!==['action',...fields[action]].sort().join(',')||Object.values(p).some(v=>typeof v!=='string'||v.length>512)||!c||Object.keys(c).sort().join(',')!=='password,username'||!username(c.username)||typeof c.password!=='string'||!c.password||c.password.length>512)throw new HttpError(400,'Invalid Payroll management request');
 if((p.user_id&&!eligible(p.user_id))||(p.username&&(!/^[a-z][a-z0-9_.-]{3,39}$/.test(p.username)||!eligible(p.username))))throw new HttpError(400,'Protected or invalid Payroll account');
 if(('password' in p)&&(p.password.length<16||Buffer.byteLength(p.password)>72))throw new HttpError(400,'Payroll temporary password must contain 16 characters and fit within 72 bytes');
 if(('email' in p)&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||p.email.length>254||!p.full_name.trim()||p.full_name.length>100))throw new HttpError(400,'Invalid Payroll profile');
 const now=Date.now(),mutating=action!=='list';
 if(!await store.rate(cfg.email,now))throw new HttpError(429,'Too many authentication attempts; wait 15 minutes');
 if(mutating){const step=matchTotp(cfg.secret,b.code,now);if(step===null||!await store.stepUp(cfg.email,cfg.version,sessionRef,step,now))throw new HttpError(403,'Enter a fresh unused authenticator code');}
 else if(b.code!=='')throw new HttpError(400,'Unexpected code');
 const call=async(path,method='GET',body,token)=>{
  const response=await fetcher(BASE+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
  // Never relay source error bodies, tokens or password data.
  if(!response.ok)throw new HttpError(502,'Payroll rejected '+(path==='/api/auth/login'?'source sign-in':'account request')+' (HTTP '+response.status+'). Refresh before retrying.');
  return await readJson(response,1000000);
 };
 let phase='sign-in';
 try{
  const login=await call('/api/auth/login','POST',{username:c.username,password:c.password});
  if(login?.ok!==true||login.firstLogin!==false||login.requiresOtp!==false||login.requiresPasswordChange||login.user?.isSuperAdmin!==true||login.user?.adminScoped!==false||login.user?.isReviewer!==false||login.user?.staffScope!==null||typeof login.accessToken!=='string'||!login.accessToken)throw new HttpError(403,'Payroll requires a current unrestricted Super Admin sign-in');
  const token=login.accessToken;phase='list';
  const roster=await call(route,'GET',undefined,token);
  if(roster?.ok!==true||!Array.isArray(roster.admins)||roster.admins.length>5000||!roster.admins.every(validAdmin)||new Set(roster.admins.map(a=>a.username)).size!==roster.admins.length)throw new HttpError(502,'Invalid Payroll administrator roster');
  if(!mutating){await store.log(cfg.email,'management_list_verified','payroll','list');return {accounts:roster.admins.map(a=>({id:a.username,full_name:a.display_name,email:a.email,is_active:a.is_active})),branches:[]};}
  const target=roster.admins.find(a=>a.username===p.user_id);
  if(action!=='create'&&!target)throw new HttpError(409,'Eligible Payroll administrator not found; refresh account records');
  await store.log(cfg.email,'management_requested','payroll',action);
  phase='mutation';
  let result;
  if(action==='create')result=await call(route,'POST',{username:p.username,display_name:p.full_name,email:p.email,password:p.password,is_active:true},token);
  else if(action==='revoke-session')result=await call(route+'/'+encodeURIComponent(p.user_id)+'/revoke','POST',undefined,token);
  else result=await call(route+'/'+encodeURIComponent(p.user_id),'PATCH',{display_name:action==='edit'?p.full_name:target.display_name,email:action==='edit'?p.email:target.email,is_active:action==='activate'?true:action==='deactivate'?false:target.is_active,...(action==='reset-password'?{password:p.password}:{})},token);
  if(result?.ok!==true||(action!=='revoke-session'&&result.admin?.username!==(action==='create'?p.username:p.user_id)))throw new Error('Unverified result');
  await store.log(cfg.email,'management_completed','payroll',action);return {ok:true};
 }catch(e){
  await store.log(cfg.email,phase==='mutation'?'management_outcome_unknown':'management_source_rejected','payroll',action+' · '+phase);
  if(phase==='mutation')throw new HttpError(502,'Payroll change not verified. Close and reload account records before retrying.');
  if(e instanceof HttpError)throw e;
  throw new HttpError(502,'Payroll source unavailable. Check connection and source authorization.');
 }
}
