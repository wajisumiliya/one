import {APPS,BASELINE_DATE,appById,actions} from './catalog.mjs';
import {HttpError,digest,ticket,equalSecret,verifyAccess,readJson,sameOrigin,safeHeaders} from './security.mjs';
import {normalizeRows,summarize} from './registry.mjs';
import {excel} from './xlsx.mjs';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:safeHeaders({'Content-Type':'application/json; charset=utf-8'})});
const audit=(db,actor,operation,app,detail)=>db.prepare('INSERT INTO audit(at,actor,operation,app,detail) VALUES(?,?,?,?,?)').bind(Date.now(),actor,operation,app,detail);
const validTicket=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const configured=(env,app)=>Boolean(app.connector&&typeof env['SYNC_'+app.connector+'_KEY']==='string'&&env['SYNC_'+app.connector+'_KEY'].length>=32);
async function save(db,app,source,rows,actor){
 const summary=summarize(rows),at=Date.now();
 await db.batch([db.prepare('INSERT INTO snapshots(app,source,captured_at,records,actor) VALUES(?,?,?,?,?) ON CONFLICT(app,source) DO UPDATE SET captured_at=excluded.captured_at,records=excluded.records,actor=excluded.actor').bind(app,source,at,JSON.stringify(rows),actor),audit(db,actor,source==='live'?'live_snapshot':'audit_import',app,JSON.stringify(summary))]);
 return {source,captured_at:at,...summary};
}
async function ingress(req,env,app){
 if(req.method!=='POST')throw new HttpError(405,'Method not allowed');
 if(!app||!configured(env,app))throw new HttpError(403,'Connector disabled');
 // Server-to-server only; never accept browser-origin requests or application auth tokens.
 if(req.headers.has('Origin'))throw new HttpError(403,'Server relay required');
 const auth=req.headers.get('authorization')||'';
 if(!auth.startsWith('Bearer ')||!await equalSecret(auth.slice(7),env['SYNC_'+app.connector+'_KEY']))throw new HttpError(403,'Invalid connector');
 const body=await readJson(req);
 if(!body||Object.keys(body).sort().join(',')!=='accounts,ticket'||!validTicket(body.ticket))throw new HttpError(400,'Invalid snapshot');
 const accounts=normalizeRows(body.accounts,true);
 // Prevent accidental complete-roster replacement by an empty/partial non-admin list.
 if(!summarize(accounts).admins)throw new HttpError(400,'Administrator roster required');
 const now=Date.now(),hash=await digest(body.ticket);
 const claimed=await env.IAM.prepare('UPDATE sync_tickets SET used_at=? WHERE digest=? AND app=? AND used_at IS NULL AND expires_at>? RETURNING actor').bind(now,hash,app.id,now).first();
 if(!claimed)throw new HttpError(409,'Expired, incorrect or used sync ticket');
 return json(await save(env.IAM,app.id,'live',accounts,claimed.actor));
}
async function dashboard(env){
 const saved=(await env.IAM.prepare('SELECT app,source,captured_at,records FROM snapshots').all()).results;
 const byApp=APPS.map(app=>{
  const sources=saved.filter(s=>s.app===app.id).map(s=>({source:s.source,captured_at:s.captured_at,...summarize(JSON.parse(s.records))}));
  return {...app,configured:configured(env,app),sources,mutations:actions.map(action=>({action,enabled:false}))};
 });
 return {baseline_date:BASELINE_DATE,apps:byApp};
}
async function presence(){
 try{
  const r=await fetch('https://hasani-workspace-api.onrender.com/api/authenticated-online',{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error();
  const data=await r.json();
  return {state:'available',window_seconds:90,apps:APPS.map(a=>{
   const v=data.apps?.find(x=>x.app_id===a.presence);
   return {app:a.id,online:Number.isSafeInteger(v?.active_users)&&v.active_users>=0?v.active_users:null,last_active:typeof v?.last_active_at==='string'?v.last_active_at:null};
  })};
 }catch{return {state:'unavailable',apps:[]}}
}
async function records(db,app,source){
 const all=(await db.prepare('SELECT app,source,captured_at,records FROM snapshots WHERE source=? AND (? IS NULL OR app=?)').bind(source,app,app).all()).results;
 return all.flatMap(s=>JSON.parse(s.records).map(row=>({application:s.app,source:s.source,observed_at:new Date(s.captured_at).toISOString(),...row})));
}
async function handle(request,env){
 const url=new URL(request.url);
 if(!env.IAM_ORIGIN||url.origin!==env.IAM_ORIGIN)throw new HttpError(403,'IAM host denied');
 const path=url.pathname,method=request.method,db=env.IAM;
 const match=/^\/ingest\/([a-z]+)$/.exec(path);
 if(match)return ingress(request,env,appById(match[1]));
 const identity=await verifyAccess(request,env);
 if(!db)throw new HttpError(503,'Registry unavailable');
 const actor=identity.email;
 if(method==='POST')sameOrigin(request,env);
 if(!['GET','POST'].includes(method))throw new HttpError(405,'Method not allowed');
 if(path==='/api/dashboard'&&method==='GET'){
  await db.prepare('INSERT OR IGNORE INTO access_sessions(session_ref,actor,observed_at) VALUES(?,?,?)').bind(identity.sessionRef,actor,Date.now()).run();
  return json({...await dashboard(env),identity:actor});
 }
 if(path==='/api/presence'&&method==='GET')return json(await presence());
 if(path==='/api/registry'&&method==='GET'){
  const app=url.searchParams.get('app'),source=url.searchParams.get('source');
  if(app&&!appById(app)||!['live','imported'].includes(source))throw new HttpError(400,'Invalid filters');
  await audit(db,actor,'registry_read',app,source).run();
  return json({rows:await records(db,app,source)});
 }
 if(path==='/api/import'&&method==='POST'){
  const body=await readJson(request);
  if(!body||Object.keys(body).sort().join(',')!=='accounts,app'||!appById(body.app))throw new HttpError(400,'Invalid import');
  return json(await save(db,body.app,'imported',normalizeRows(body.accounts),actor));
 }
 if(path==='/api/ticket'&&method==='POST'){
  const body=await readJson(request,1000),app=appById(body?.app);
  if(!body||Object.keys(body).join(',')!=='app'||!app||!configured(env,app))throw new HttpError(409,'Live connector unavailable');
  const raw=ticket(),now=Date.now();
  await db.batch([db.prepare('DELETE FROM sync_tickets WHERE expires_at<=? OR (app=? AND actor=?)').bind(now,app.id,actor),db.prepare('INSERT INTO sync_tickets(digest,app,actor,expires_at) VALUES(?,?,?,?)').bind(await digest(raw),app.id,actor,now+300000),audit(db,actor,'sync_ticket_created',app.id,'5 minute validity')]);
  return json({ticket:raw,expires_at:now+300000});
 }
 if(path==='/api/audit'&&method==='GET')return json({events:(await db.prepare('SELECT at,actor,operation,app,detail FROM audit ORDER BY id DESC LIMIT 500').all()).results,sessions:(await db.prepare('SELECT actor,observed_at FROM access_sessions ORDER BY observed_at DESC LIMIT 200').all()).results});
 if(path==='/api/export.xlsx'&&method==='GET'){
  const source=url.searchParams.get('source');if(!['live','imported'].includes(source))throw new HttpError(400,'Select source');
  const rows=await records(db,null,source);
  await audit(db,actor,'xlsx_export',null,source).run();
  return new Response(excel([['Application','Source','Observed (UTC)','Username','Name','Role','Branch / scope','Status'],...rows.map(r=>[r.application,r.source,r.observed_at,r.username,r.name,r.role,r.branch,r.active===null?'Unknown':r.active?'Active':'Inactive'])]),{headers:safeHeaders({'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="Hasani_One_IAM_'+source+'.xlsx"'})});
 }
 if(path==='/api/report'&&method==='POST'){await audit(db,actor,'print_report',null,'Dashboard print requested').run();return json({ok:true})}
 // All account mutation routes are deliberately absent and denied, even for the owner.
 if(path.startsWith('/api/')||path.startsWith('/ingest/'))throw new HttpError(404,'Unsupported IAM operation');
 if(method!=='GET'||!['/','/index.html','/app.js','/style.css'].includes(path))throw new HttpError(404,'Not found');
 const asset=await env.ASSETS.fetch(request);
 const headers=safeHeaders({'Content-Type':asset.headers.get('content-type')||'text/plain'});
 return new Response(asset.body,{status:asset.status,headers});
}
export default {async fetch(request,env){try{return await handle(request,env)}catch(e){return json({error:e instanceof HttpError?e.message:'IAM service unavailable'},e instanceof HttpError?e.status:503)}}};
export {handle,presence};
