import {appSso,authorizeSso,sourceSso} from './sso.mjs';
import {readFile} from 'node:fs/promises';
import {APPS,BASELINE_DATE,appById,actions} from './catalog.mjs';
import {HttpError,digest,ticket,validTicket,equalSecret,authConfig,verifyPassword,matchTotp,cookieValue,sessionCookie,readJson,sameOrigin,safeHeaders} from './security.mjs';
import {normalizeRows,summarize} from './registry.mjs';
import {excel} from './xlsx.mjs';
import {managementCapabilities} from './management.mjs';
import {poConfigured,poActions,executePoManagement} from './po-management.mjs';
import {payrollConfigured,payrollActions,executePayrollManagement} from './payroll-management.mjs';
import {directConfigured,directActions,claimManagement,executeManagement} from './direct-management.mjs';
const json=(value,status=200,extra={})=>new Response(JSON.stringify(value),{status,headers:safeHeaders({'Content-Type':'application/json; charset=utf-8',...extra})});
const configured=(env,app)=>Boolean(app.connector&&typeof env['SYNC_'+app.connector+'_KEY']==='string'&&env['SYNC_'+app.connector+'_KEY'].length>=32);
const assetMap={'sso.html':'text/html; charset=utf-8','sso.js':'text/javascript; charset=utf-8','login.html':'text/html; charset=utf-8','index.html':'text/html; charset=utf-8','app.js':'text/javascript; charset=utf-8','login.js':'text/javascript; charset=utf-8','style.css':'text/css; charset=utf-8','Logo.jpeg':'image/jpeg'};
async function asset(name){return new Response(await readFile(new URL('../public/'+name,import.meta.url)),{headers:safeHeaders({'Content-Type':assetMap[name]})})}
async function ingress(req,env,store,app){
 if(req.method!=='POST')throw new HttpError(405,'Method not allowed');
 if(!app||!configured(env,app))throw new HttpError(403,'Connector disabled');
 if(req.headers.has('Origin'))throw new HttpError(403,'Server relay required');
 const auth=req.headers.get('authorization')||'';
 if(!auth.startsWith('Bearer ')||!equalSecret(auth.slice(7),env['SYNC_'+app.connector+'_KEY']))throw new HttpError(403,'Invalid connector');
 const body=await readJson(req);
 if(!body||Object.keys(body).sort().join(',')!=='accounts,ticket'||!validTicket(body.ticket))throw new HttpError(400,'Invalid snapshot');
 const accounts=normalizeRows(body.accounts,true),summary=summarize(accounts);
 if(!summary.admins)throw new HttpError(400,'Administrator roster required');
 const now=Date.now();
 if(!await store.ingest(digest(body.ticket),app.id,accounts,now,summary))throw new HttpError(409,'Expired, incorrect or used sync ticket');
 return json({source:'live',captured_at:now,...summary});
}
async function dashboard(env,store){
 const saved=await store.snapshots();
 return {baseline_date:BASELINE_DATE,apps:APPS.map(app=>({...app,sso:appSso(env,app.id),ssoStatus:appSso(env,app.id)?'Configured — live verification required':['school','payroll'].includes(app.id)?'Pilot disabled':'Native sign-in required',configured:configured(env,app),sources:saved.filter(s=>s.app===app.id).map(s=>({source:s.source,captured_at:s.captured_at,...summarize(s.records)})),management:{...managementCapabilities(app.id),directConfigured:(app.id==='school'&&directConfigured(env))||(app.id==='payroll'&&payrollConfigured(env))||(app.id==='po'&&poConfigured(env)),directActions:app.id==='school'&&directConfigured(env)?directActions:app.id==='payroll'&&payrollConfigured(env)?payrollActions:app.id==='po'&&poConfigured(env)?poActions:[],nativeSignIn:(app.id==='payroll'&&payrollConfigured(env))||(app.id==='po'&&poConfigured(env))},mutations:actions.map(action=>({action,enabled:false}))}))};
}
async function presence(){
 try{
  const r=await fetch('https://hasani-workspace-api.onrender.com/api/authenticated-online',{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error();
  const data=await r.json();
  return {state:'available',window_seconds:90,apps:APPS.map(a=>{const v=data.apps?.find(x=>x.app_id===a.presence);return {app:a.id,online:Number.isSafeInteger(v?.active_users)&&v.active_users>=0?v.active_users:null,last_active:typeof v?.last_active_at==='string'?v.last_active_at:null}})};
 }catch{return {state:'unavailable',apps:[]}}
}
async function records(store,app,source){
 return (await store.snapshots(app,source)).flatMap(s=>s.records.map(row=>({application:s.app,source:s.source,observed_at:new Date(s.captured_at).toISOString(),...row})));
}
async function handle(req,env,store){
 const url=new URL(req.url),method=req.method;
 if(url.origin!==env.IAM_ORIGIN||!url.pathname.startsWith('/iam/'))throw new HttpError(403,'IAM host denied');
 const cfg=authConfig(env),path=url.pathname.slice(4);
 const match=/^\/ingest\/([a-z]+)$/.exec(path);
 if(match)return ingress(req,env,store,appById(match[1]));
 if(path==='/api/management/claim')return json(await claimManagement(req,env,store));
 if(['/api/sso/exchange','/api/sso/check'].includes(path))return json(await sourceSso(req,env,store,cfg,path));
 if(['/api/sso/payroll/exchange','/api/sso/payroll/check'].includes(path))return json(await sourceSso(req,env,store,cfg,path,'payroll'));
 if(method==='POST')sameOrigin(req,env);
 if(!['GET','POST'].includes(method))throw new HttpError(405,'Method not allowed');
 if(path==='/api/login'&&method==='POST'){
  const body=await readJson(req,2048);
  if(!body||Object.keys(body).sort().join(',')!=='code,email,password'||typeof body.email!=='string'||body.email.length>254||typeof body.password!=='string'||body.password.length>512||typeof body.code!=='string')throw new HttpError(400,'Invalid login input');
  const now=Date.now();
  // Database-backed limit, shared across processes. Never key limits on client-supplied identity.
  if(!await store.rate(cfg.email,now))throw new HttpError(429,'Too many IAM sign-in attempts. Wait 15 minutes.');
  const passwordOk=await verifyPassword(body.password,cfg.hash),step=matchTotp(cfg.secret,body.code,now);
  if(body.email.trim().toLowerCase()!==cfg.email||!passwordOk||step===null){
   await store.log(cfg.email,'iam_login_denied',null,'Invalid credentials or MFA');throw new HttpError(403,'Invalid IAM credentials or authenticator code');
  }
  const raw=ticket();
  if(!await store.login({email:cfg.email,version:cfg.version,step,tokenHash:digest(raw),now,expires:now+3600000})){
   await store.log(cfg.email,'iam_login_denied',null,'Authenticator code replay');throw new HttpError(403,'Authenticator code already used; wait for the next code.');
  }
  return json({ok:true},200,{'Set-Cookie':sessionCookie(raw)});
 }
 if(method==='GET'&&['/sso/school','/sso/payroll'].includes(path))return asset('sso.html');
 if(method==='GET'&&['/sso.js','/style.css','/login.js','/Logo.jpeg'].includes(path))return asset(path.slice(1));
 const raw=cookieValue(req),ref=raw?digest(raw):null;
 const authenticated=ref&&await store.session(ref,cfg.email,cfg.version,Date.now());
 if(method==='GET'&&(path==='/'||path==='/index.html'||path==='/login'))return asset(authenticated?'index.html':'login.html');
 if(!authenticated)throw new HttpError(401,'Sign in with IAM MFA first');
 const actor=cfg.email;
 if(path==='/api/sso/authorize'&&method==='POST')return json(await authorizeSso(req,env,store,cfg,ref));
 if(path==='/api/sso/payroll/authorize'&&method==='POST')return json(await authorizeSso(req,env,store,cfg,ref,'payroll'));
 if(path==='/api/logout'&&method==='POST'){await store.logout(ref,actor,Date.now());return json({ok:true},200,{'Set-Cookie':sessionCookie('',0)})}
 // A launcher records only intent, not successful application authentication.
 // The destination is selected exclusively from the server-side catalog/config.
 const launch=/^\/launch\/([a-z]+)\/(native|sso)$/.exec(path);
 if(launch&&method==='GET'){
  const app=appById(launch[1]),mode=launch[2];
  if(!app||url.search||req.headers.get('sec-fetch-site')==='cross-site')throw new HttpError(400,'Invalid application launch');
  const destination=mode==='native'?app.url:appSso(env,app.id)?.startUrl;
  if(!destination)throw new HttpError(409,'Single sign-on is not configured. Use the native application sign-in.');
  await store.log(actor,'application_launch_requested',app.id,mode==='native'?'Native application launch requested; sign-in not verified':'SSO pilot launch requested; sign-in not verified');
  return new Response(null,{status:303,headers:safeHeaders({'Location':destination})});
 }
 if(path==='/api/dashboard'&&method==='GET')return json({...await dashboard(env,store),identity:actor});
 if(path==='/api/presence'&&method==='GET')return json(await presence());
 if(path==='/api/management/po'&&method==='POST')return json(await executePoManagement(req,env,store,cfg,ref));
 if(path==='/api/management/payroll'&&method==='POST')return json(await executePayrollManagement(req,env,store,cfg,ref));
 if(path==='/api/management/execute'&&method==='POST')return json(await executeManagement(req,env,store,cfg,ref));
 if(path==='/api/registry'&&method==='GET'){
  const app=url.searchParams.get('app')||null,source=url.searchParams.get('source');
  if(app&&!appById(app)||!['live','imported'].includes(source))throw new HttpError(400,'Invalid filters');
  await store.log(actor,'registry_read',app,source);
  return json({rows:await records(store,app,source)});
 }
 if(path==='/api/import'&&method==='POST'){
  const body=await readJson(req);
  if(!body||Object.keys(body).sort().join(',')!=='accounts,app'||!appById(body.app))throw new HttpError(400,'Invalid import');
  const rows=normalizeRows(body.accounts),summary=summarize(rows),at=Date.now();
  await store.import(body.app,rows,actor,at,summary);
  return json({source:'imported',captured_at:at,...summary});
 }
 if(path==='/api/ticket'&&method==='POST'){
  const body=await readJson(req,1000),app=appById(body?.app);
  if(!body||Object.keys(body).join(',')!=='app'||!app||!configured(env,app))throw new HttpError(409,'Live connector unavailable');
  const raw=ticket(),now=Date.now();
  await store.ticket(digest(raw),app.id,actor,now);
  return json({ticket:raw,expires_at:now+300000});
 }
 if(path==='/api/audit'&&method==='GET')return json(await store.audit());
 if(path==='/api/export.xlsx'&&method==='GET'){
  const source=url.searchParams.get('source'),app=url.searchParams.get('app')||null;if(!['live','imported'].includes(source)||app&&!appById(app))throw new HttpError(400,'Invalid filters');
  const rows=await records(store,app,source);await store.log(actor,'xlsx_export',app,source);
  return new Response(excel([['Application','Source','Observed (UTC)','Username','Name','Role','Branch / scope','Status'],...rows.map(r=>[r.application,r.source,r.observed_at,r.username,r.name,r.role,r.branch,r.active===null?'Unknown':r.active?'Active':'Inactive'])]),{headers:safeHeaders({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="Hasani_One_IAM_'+source+'.xlsx"'})});
 }
 if(path==='/api/report'&&method==='POST'){await store.log(actor,'print_report',null,'Dashboard print requested');return json({ok:true})}
 if(path==='/app.js'&&method==='GET')return asset('app.js');
 // Deliberately no account-changing routes.
 throw new HttpError(404,'Unsupported IAM operation');
}
export async function handleIam(req,env,store){try{return await handle(req,env,store)}catch(e){return json({error:e instanceof HttpError?e.message:'IAM service unavailable'},e instanceof HttpError?e.status:503)}}
