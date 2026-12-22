import test from 'node:test';
import assert from 'node:assert/strict';
import {handleIam} from '../src/index.mjs';
import {passwordHash,verifyPassword,base32,totp,matchTotp,digest,readJson,COOKIE} from '../src/security.mjs';
import {normalizeRows,summarize} from '../src/registry.mjs';
import {APPS} from '../src/catalog.mjs';
import {excel} from '../src/xlsx.mjs';
import {createStore} from '../src/postgres.mjs';
import {readFileSync} from 'node:fs';
const origin='https://hasani-workspace-api.onrender.com',password='local-test-only-password-2026',email='owner@example.test';
const secret=base32(Buffer.from('12345678901234567890'));
const env={IAM_ENABLED:'true',IAM_ORIGIN:origin,IAM_ADMIN_EMAIL:email,IAM_PASSWORD_HASH:await passwordHash(password,'01234567890123456789012345678901'),IAM_TOTP_SECRET:secret,SYNC_SCHOOL_KEY:'s'.repeat(64),SYNC_PO_KEY:'p'.repeat(64)};
const acct={username:'admin@example.test',name:'Test',role:'admin',branch:'HQ',active:true};
const code=()=>totp(secret,Math.floor(Date.now()/30000));
function req(path,{body,cookie,headers={},host=origin}={}){
 return new Request(host+'/iam'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{Origin:origin,'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
function memory(){
 const sessions=new Map(),tickets=new Map(),snapshots=new Map(),events=[],history=[];let last=-1,attempts=0;
 return {sessions,tickets,events,async rate(){return ++attempts<=8},async login(v){if(v.step<=last)return false;last=v.step;sessions.set(v.tokenHash,v);history.push({actor:v.email,observed_at:v.now});return true},async session(h,e,v,now){const s=sessions.get(h);return !!s&&s.email===e&&s.version===v&&s.expires>now},async logout(h){sessions.delete(h)},async log(...args){events.push(args)},async snapshots(app,source){return [...snapshots.values()].filter(s=>(!app||s.app===app)&&(!source||s.source===source))},async import(app,rows,actor,at){snapshots.set(app+'imported',{app,source:'imported',records:rows,captured_at:at})},async ticket(hash,app,actor,now){for(const [h,v] of tickets)if(v.app===app&&v.actor===actor)tickets.delete(h);tickets.set(hash,{app,actor,expires:now+300000})},async ingest(hash,app,rows,now){const t=tickets.get(hash);if(!t||t.app!==app||t.used||t.expires<=now)return false;t.used=true;snapshots.set(app+'live',{app,source:'live',records:rows,captured_at:now});return true},async audit(){return {events,sessions:history}}}
}
async function login(store,e=env){const r=await handleIam(req('/api/login',{body:{email,password,code:code()}}),e,store);assert.equal(r.status,200);const header=r.headers.get('set-cookie');assert.match(header,/Secure; HttpOnly; SameSite=Strict/);return header.split(';')[0]}
test('baseline 8/285/17/264/21',()=>{assert.equal(APPS.length,8);for(const [k,n] of Object.entries({total:285,admins:17,active:264,inactive:21}))assert.equal(APPS.reduce((a,x)=>a+x[k],0),n)});
test('scrypt passwords validated, wrong password denied, RFC 6238 SHA-1 test vector',async()=>{assert.equal(await verifyPassword(password,env.IAM_PASSWORD_HASH),true);assert.equal(await verifyPassword('wrong',env.IAM_PASSWORD_HASH),false);assert.equal(totp(secret,1),'287082');assert.equal(matchTotp(secret,'287082',59000),1);assert.equal(matchTotp(secret,'notcode',59000),null)});
test('no public registry, MFA login, replay, rotation, logout, origin checks',async()=>{
 const s=memory();
 assert.equal((await handleIam(req('/api/dashboard'),env,s)).status,401);
 assert.equal((await handleIam(req('/api/dashboard'),{...env,IAM_ENABLED:'false'},s)).status,503);
 assert.equal((await handleIam(req('/api/login',{body:{email,password,code:code()},headers:{Origin:'https://evil.test'}}),env,s)).status,403);
 assert.equal((await handleIam(req('/api/login',{body:{email,password:'wrong',code:code()}}),env,s)).status,403);
 assert.equal((await handleIam(req('/api/login',{body:{email,password,code:'invalid'}}),env,s)).status,403);
 const cookie=await login(s);
 assert.equal(s.sessions.has(cookie.slice(COOKIE.length+1)),false);assert.equal(s.sessions.has(digest(cookie.slice(COOKIE.length+1))),true);
 const r=await handleIam(req('/api/dashboard',{cookie}),env,s);assert.equal(r.status,200);assert.ok((await r.json()).apps.every(a=>a.mutations.every(m=>!m.enabled)));
 assert.equal((await handleIam(req('/api/login',{body:{email,password,code:code()}}),env,s)).status,403);
 assert.equal((await handleIam(req('/api/dashboard',{cookie}),{...env,IAM_TOTP_SECRET:base32(Buffer.alloc(20,7))},s)).status,401);
 assert.equal((await handleIam(req('/api/logout',{body:{},cookie,headers:{Origin:'https://evil.test'}}),env,s)).status,403);
 assert.equal((await handleIam(req('/api/logout',{body:{},cookie}),env,s)).status,200);
 assert.equal((await handleIam(req('/api/dashboard',{cookie}),env,s)).status,401);
});
test('persisted rate guard applied before scrypt and MFA; disabled configuration never authenticates',async()=>{const s=memory();s.rate=async()=>false;assert.equal((await handleIam(req('/api/login',{body:{email,password,code:code()}}),env,s)).status,429);assert.equal(s.sessions.size,0)});
test('registry and source sync: privilege, origin, source binding, replay, import separation and mutation denied',async()=>{
 const s=memory(),cookie=await login(s),post=(p,b,h={})=>req(p,{cookie,body:b,headers:h});
 assert.equal((await handleIam(post('/api/import',{app:'school',accounts:[acct]},{Origin:'https://evil.test'}),env,s)).status,403);
 assert.equal((await handleIam(post('/api/import',{app:'school',accounts:[acct]}),env,s)).status,200);
 assert.equal((await handleIam(post('/api/ticket',{app:'fleet'}),env,s)).status,409);
 const resp=await handleIam(post('/api/ticket',{app:'school'}),env,s),{ticket}=await resp.json();assert.equal(resp.status,200);
 // Construct server-side request without Origin; explicit Origin remains rejected.
 const relay=(app,key,body,extra={})=>new Request(origin+'/iam/ingest/'+app,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,...extra},body:JSON.stringify(body)});
 const body={ticket,accounts:[{...acct,username:'live@example.test'}]};
 for(const [app,key,extra,status] of [['school','wrong',{},403],['school',env.SYNC_SCHOOL_KEY,{Origin:origin},403],['po',env.SYNC_PO_KEY,{},409]])assert.equal((await handleIam(relay(app,key,body,extra),env,s)).status,status);
 assert.equal((await handleIam(relay('school',env.SYNC_SCHOOL_KEY,body),env,s)).status,200);
 assert.equal((await handleIam(relay('school',env.SYNC_SCHOOL_KEY,body),env,s)).status,409);
 assert.equal((await (await handleIam(req('/api/registry?app=school&source=imported',{cookie}),env,s)).json()).rows[0].username,acct.username);
 assert.equal((await (await handleIam(req('/api/registry?app=school&source=live',{cookie}),env,s)).json()).rows[0].username,'live@example.test');
 assert.equal((await handleIam(post('/api/users/reset-password',{}),env,s)).status,404);
 const x=await handleIam(req('/api/export.xlsx?source=live',{cookie}),env,s);assert.equal(x.status,200);assert.equal(x.headers.get('cache-control'),'no-store, private');
 assert.ok(!JSON.stringify([...s.tickets]).includes(ticket));
});
test('allowlisted roster only and duplicate rejection',()=>{assert.equal(summarize(normalizeRows([acct],true)).admins,1);for(const v of [{...acct,password:'x'},{...acct,token:'x'},{...acct,username:''},{...acct,active:null}])assert.throws(()=>normalizeRows([v],true));assert.throws(()=>normalizeRows([acct,acct],true))});
test('bounded JSON body; static login and protected app script',async()=>{await assert.rejects(readJson(new Request(origin,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"x":"'+('a'.repeat(1000))+'"}'}),100),/too large/);const s=memory();const r=await handleIam(req('/'),env,s);assert.match(await r.text(),/Secure sign-in/);assert.equal((await handleIam(req('/app.js'),env,s)).status,401)});
test('SQL uses isolated schema, transactional ticket + snapshot, MFA replay conditional',async()=>{
 const calls=[];const c={query:async(sql,args)=>{calls.push(sql);return {rows:sql.startsWith('UPDATE hasani_iam.sync_tickets')?[{actor:email}]:[],rowCount:1}},release(){}};const db={connect:async()=>c,query:c.query};const store=createStore(db);
 assert.equal(await store.ingest('hash','school',[acct],Date.now(),{}),true);assert.equal(calls[0],'BEGIN');assert.equal(calls.at(-1),'COMMIT');assert.ok(calls.some(x=>x.includes('used_at IS NULL')));assert.ok(calls.some(x=>x.startsWith('INSERT INTO hasani_iam.snapshots')));
 calls.length=0;assert.equal(await store.login({email,version:'v',step:1,tokenHash:'h',now:1,expires:2}),true);assert.ok(calls.some(x=>x.includes('mfa_replay.last_step<excluded.last_step')));assert.equal(calls.at(-1),'COMMIT');
 const schema=readFileSync(new URL('../migrations/0001_registry.sql',import.meta.url),'utf8');assert.ok(!/ALTER TABLE|DROP TABLE|public\./i.test(schema));
});
test('Excel literal cells cannot become formulas',()=>{const output=Buffer.from(excel([['=1+2','<script>']]));assert.equal(output.readUInt32LE(0),0x04034b50);assert.ok(output.includes(Buffer.from('t="inlineStr"')));assert.ok(output.includes(Buffer.from('&lt;script&gt;')));assert.ok(!output.includes(Buffer.from('<f>')))});
test('Render mount remains isolated, disabled or wrong host does not initialize database',async()=>{
 const {installIam}=await import('../src/render.mjs');let handler,queries=0;
 const app={use(path,fn){assert.equal(path,'/iam');handler=fn}},pool={async query(sql){queries++;assert.match(sql,/CREATE SCHEMA IF NOT EXISTS hasani_iam/);return {rows:[]}}};
 const call=async(host,settings)=>{
  installIam(app,pool,settings);let status=200,body,headers={};
  const response={status(v){status=v;return this},set(k,v){headers[k]=v;return this},send(v){body=v;return this},end(v){body=v;return this}};
  await handler({headers:{host},path:'/',originalUrl:'/iam/',url:'/',method:'GET'},response);
  return {status,body:String(body),headers};
 };
 assert.equal((await call('evil.example',env)).status,403);
 assert.equal((await call('hasani-workspace-api.onrender.com',{...env,IAM_ENABLED:'false'})).status,503);
 assert.equal(queries,0);
 const ready=await call('hasani-workspace-api.onrender.com',env);assert.equal(ready.status,200);assert.match(ready.body,/Secure sign-in/);assert.equal(queries,1);
});

test('All applications uses SQL null rather than empty text, and selected exports use app filter',async()=>{
 const s=memory(),cookie=await login(s),calls=[];const original=s.snapshots;
 s.snapshots=async(app,source)=>{calls.push([app,source]);return original(app,source)};
 await s.import('school',[acct],email,Date.now());await s.import('payroll',[{...acct,username:'payroll@example.test'}],email,Date.now());
 const res=await handleIam(req('/api/registry?app=&source=imported',{cookie}),env,s);
 assert.equal(res.status,200);assert.equal((await res.json()).rows.length,2);assert.deepEqual(calls.at(-1),[null,'imported']);
 const x=await handleIam(req('/api/export.xlsx?source=imported&app=school',{cookie}),env,s);
 assert.equal(x.status,200);assert.deepEqual(calls.at(-1),['school','imported']);assert.ok(!Buffer.from(await x.arrayBuffer()).includes(Buffer.from('payroll@example.test')));
 assert.equal((await handleIam(req('/api/export.xlsx?source=imported&app=unknown',{cookie}),env,s)).status,400);
});

test('management routes fail closed without dedicated connector and no redirect remains',async()=>{
 const s=memory(),payload={app:'school',code:'',payload:{action:'list'}};
 assert.equal((await handleIam(req('/api/management/execute',{body:payload}),env,s)).status,401);
 const cookie=await login(s);
 assert.equal((await handleIam(req('/api/management/execute',{cookie,body:payload}),env,s)).status,409);
 assert.equal((await handleIam(req('/api/management/launch',{cookie,body:{app:'school',action:'create'}}),env,s)).status,404);
 assert.equal((await handleIam(req('/api/management/execute',{cookie,body:payload,headers:{Origin:'https://evil.test'}}),env,s)).status,403);
});

test('dedicated management claim binds payload, uses fresh MFA, and does not store password',async()=>{
 const {executeManagement,claimManagement}=await import('../src/direct-management.mjs');
 const e={...env,IAM_MANAGEMENT_SCHOOL_KEY:'a'.repeat(64)},s=memory(),claims=new Set(),issued=[],cfg={email,secret,version:'v'};
 s.stepUp=async()=>true;s.issueManagement=async(hash,actor,now,action)=>{issued.push({hash,actor,action});claims.add(hash)};
 s.claimManagement=async(hash)=>claims.delete(hash);
 const payload={action:'reset-password',user_id:'00000000-0000-4000-8000-000000000001',password:'do-not-store-this'};
 const req2=()=>req('/api/management/execute',{body:{app:'school',code:code(),payload}});
 const fetcher=async(url,options)=>{
  assert.equal(url,'https://hasani-school-purchase.pages.dev/api/admin/iam-management');
  const {nonce,payload:p}=JSON.parse(options.body);assert.deepEqual(p,payload);
  const makeClaim=payloadDigest=>new Request(origin+'/iam/api/management/claim',{method:'POST',headers:{Authorization:'Bearer '+e.IAM_MANAGEMENT_SCHOOL_KEY,'Content-Type':'application/json'},body:JSON.stringify({nonce,payloadDigest})});
  await assert.rejects(claimManagement(makeClaim(digest('changed')),e,s),/Expired or used/);
  const valid=makeClaim(digest(JSON.stringify(p)));
  assert.deepEqual(await claimManagement(valid,e,s),{ok:true});
  await assert.rejects(claimManagement(makeClaim(digest(JSON.stringify(p))),e,s),/Expired or used/);
  return Response.json({data:{id:p.user_id}});
 };
 assert.deepEqual(await executeManagement(req2(),e,s,cfg,'ref',fetcher),{ok:true});
 assert.ok(!JSON.stringify(issued).includes(payload.password));assert.ok(!JSON.stringify(s.events).includes(payload.password));
 s.stepUp=async()=>false;await assert.rejects(executeManagement(req2(),e,s,cfg,'ref',fetcher),/fresh unused/);
});

test('Payroll native connector is opt-in, authenticates each operation and never forwards source tokens or credentials to audit',async()=>{
 const {executePayrollManagement}=await import('../src/payroll-management.mjs');
 const e={...env,IAM_PAYROLL_NATIVE_MANAGEMENT:'true'},s=memory(),cfg={email,secret,version:'v'},source={username:'owner',password:'source-private-password'};
 const target={username:'eligible',display_name:'Eligible',email:'eligible@example.test',is_active:true};
 const loginResponse={ok:true,firstLogin:false,requiresOtp:false,accessToken:'source-private-token',user:{isSuperAdmin:true,adminScoped:false,isReviewer:false,staffScope:null}};
 const calls=[];let authorized=true;s.stepUp=async()=>true;
 const fetcher=async(url,opts)=>{
  calls.push([url,opts.method,opts.body?JSON.parse(opts.body):null]);
  assert.equal(new URL(url).origin,'https://hasaniworkhub.onrender.com');assert.equal(opts.redirect,'error');
  if(url.endsWith('/api/auth/login'))return Response.json(authorized?loginResponse:{...loginResponse,user:{...loginResponse.user,isSuperAdmin:false}});
  assert.equal(opts.headers.Authorization,'Bearer source-private-token');
  if(opts.method==='GET')return Response.json({ok:true,admins:[target]});
  return Response.json({ok:true,admin:{username:target.username}});
 };
 const request=(payload,otp='')=>req('/api/management/payroll',{body:{app:'payroll',code:otp,source,payload}});
 await assert.rejects(executePayrollManagement(request({action:'list'}),env,s,cfg,'ref',fetcher),/not configured/);
 assert.equal(calls.length,0);
 assert.deepEqual(await executePayrollManagement(request({action:'list'}),e,s,cfg,'ref',fetcher),{accounts:[{id:target.username,full_name:target.display_name,email:target.email,is_active:true}],branches:[]});
 assert.deepEqual(await executePayrollManagement(request({action:'reset-password',user_id:target.username,password:'new-temporary-password'},code()),e,s,cfg,'ref',fetcher),{ok:true});
 assert.deepEqual(calls.at(-1)[2],{display_name:target.display_name,email:target.email,is_active:true,password:'new-temporary-password'});
 const n=calls.length;
 await assert.rejects(executePayrollManagement(request({action:'deactivate',user_id:'admin'},code()),e,s,cfg,'ref',fetcher),/Protected/);assert.equal(calls.length,n);
 authorized=false;
 await assert.rejects(executePayrollManagement(request({action:'list'}),e,s,cfg,'ref',fetcher),/unrestricted Super Admin/);
 assert.equal(calls.length,n+1);
 s.stepUp=async()=>false;
 await assert.rejects(executePayrollManagement(request({action:'deactivate',user_id:target.username},code()),e,s,cfg,'ref',fetcher),/fresh unused/);
 assert.equal(calls.length,n+1);
 assert.ok(!JSON.stringify(s.events).includes(source.password));assert.ok(!JSON.stringify(s.events).includes(loginResponse.accessToken));assert.ok(!JSON.stringify(s.events).includes('new-temporary-password'));
});

test('School list errors identify the failing stage without reflecting upstream secrets',async()=>{
 const {executeManagement}=await import('../src/direct-management.mjs');
 const e={...env,IAM_MANAGEMENT_SCHOOL_KEY:'a'.repeat(64)},s=memory(),cfg={email,secret,version:'v'};
 s.issueManagement=async()=>{};
 const request=()=>req('/api/management/execute',{body:{app:'school',code:'',payload:{action:'list'}}});
 await assert.rejects(executeManagement(request(),e,s,cfg,'ref',async()=>new Response('secret upstream data',{status:503})),e=>/HTTP 503/.test(e.message)&&!e.message.includes('secret upstream data'));
 await assert.rejects(executeManagement(request(),e,s,cfg,'ref',async()=>Response.json({accounts:[null],branches:[]})),/Invalid source response/);
});

test('PO native creation uses existing HQ source endpoint, an active branch and minimal staff privileges only',async()=>{
 const {executePoManagement,poConfigured}=await import('../src/po-management.mjs');
 const key='sb_publishable_'+'X'.repeat(30),e={...env,IAM_PO_NATIVE_MANAGEMENT:'true',IAM_PO_PUBLISHABLE_KEY:key},s=memory(),cfg={email,secret,version:'v'};
 const source={username:'hq@example.test',password:'source-password-private'};
 const hq='00000000-0000-4000-8000-000000000001',branch='00000000-0000-4000-8000-000000000002',newId='00000000-0000-4000-8000-000000000003',hqBranch='00000000-0000-4000-8000-000000000004';
 const owner={id:hq,display_name:'HQ',email:source.username,role:'HQ_ADMIN',active:true,permissions:[],user_branch_access:[]};
 let roster=[owner],sourceAdmin=true,mismatch=false,mfa=false;
 const calls=[];
 s.stepUp=async()=>true;
 const request=(payload,otp='')=>req('/api/management/po',{body:{app:'po',code:otp,source,payload}});
 const fetcher=async(url,opts)=>{
  const data=opts.body?JSON.parse(opts.body):null;calls.push({url,method:opts.method,data});
  assert.equal(opts.redirect,'error');
  assert(!/service_role|\/auth\/v1\/admin|\/rest\/v1\/profiles/.test(url));
  if(url.includes('/token?')){assert.equal(opts.headers.apikey,key);return Response.json({access_token:'private-po-token',user:{id:hq,...(mfa?{factors:[{status:'verified'}]}:{})}})}
  if(url.includes('/logout?')){assert.equal(url,'https://kakpeayaqquuwlyxkcdg.supabase.co/auth/v1/logout?scope=local');return new Response(null,{status:204});}
  assert.equal(opts.headers.Authorization,'Bearer private-po-token');
  if(url.includes('/rest/v1/branches?'))return Response.json([{id:branch,code:'JITRA',name:'Jitra',active:true},{id:hqBranch,code:'HQ',name:'HQ',active:true}]);
  assert.equal(url,'https://hasani-po-tracker.pages.dev/api/hbpo-user-admin');assert.equal(opts.headers.Origin,'https://hasani-po-tracker.pages.dev');
  if(data.action==='list')return Response.json({users:sourceAdmin?roster:[{...owner,role:'BRANCH_STAFF'}]});
  assert.equal(data.action,'create');assert.equal(data.role,'BRANCH_STAFF');assert.deepEqual(data.permissions,['VIEW_PO','SCAN']);assert.deepEqual(data.branchIds,[branch]);assert.equal(data.active,true);
  roster=[...roster,{id:newId,display_name:data.displayName,email:data.email,role:data.role,active:true,permissions:data.permissions,user_branch_access:mismatch?[]:[{branch_id:branch}]}];
  return Response.json({id:newId,email:data.email},{status:201});
 };
 assert.equal(poConfigured({IAM_PO_NATIVE_MANAGEMENT:'true',IAM_PO_PUBLISHABLE_KEY:'sb_secret_abc'}),false);
 await assert.rejects(executePoManagement(request({action:'list'}),env,s,cfg,'ref',fetcher),/not configured/);
 const list=await executePoManagement(request({action:'list'}),e,s,cfg,'ref',fetcher);assert.deepEqual(list.branches,[{id:branch,name:'JITRA · Jitra'}]);
 assert.equal(calls.at(-1).url.endsWith('scope=local'),true);
 const p={action:'create',full_name:'New staff',email:'staff@example.test',branch_id:branch,password:'temporary-password'};
 await assert.rejects(executePoManagement(request({...p,role:'HQ_ADMIN'},code()),e,s,cfg,'ref',fetcher),/Invalid/);
 await assert.rejects(executePoManagement(request({action:'reset-password',user_id:hq,password:'temporary-password'},code()),e,s,cfg,'ref',fetcher),/Invalid/);
 await assert.rejects(executePoManagement(request({...p,branch_id:hqBranch},code()),e,s,cfg,'ref',fetcher),/Branch unavailable/);
 sourceAdmin=false;
 await assert.rejects(executePoManagement(request(p,code()),e,s,cfg,'ref',fetcher),/active HQ administrator/);
 sourceAdmin=true;mfa=true;
 await assert.rejects(executePoManagement(request(p,code()),e,s,cfg,'ref',fetcher),/Source MFA/);mfa=false;
 assert.deepEqual(await executePoManagement(request(p,code()),e,s,cfg,'ref',fetcher),{ok:true});
 assert.equal(calls.filter(c=>c.data?.action==='create').length,1);
 await assert.rejects(executePoManagement(request(p,code()),e,s,cfg,'ref',fetcher),/already exists/);
 assert.equal(calls.filter(c=>c.data?.action==='create').length,1);
 assert(!JSON.stringify(s.events).includes(source.password));assert(!JSON.stringify(s.events).includes('private-po-token'));
});

test('PO uncertain branch assignment never reports successful creation or automatically retries',async()=>{
 const {executePoManagement}=await import('../src/po-management.mjs');
 const e={...env,IAM_PO_NATIVE_MANAGEMENT:'true',IAM_PO_PUBLISHABLE_KEY:'sb_publishable_'+'a'.repeat(30)},s=memory(),cfg={email,secret,version:'v'};
 s.stepUp=async()=>true;
 const id='00000000-0000-4000-8000-000000000001',branch='00000000-0000-4000-8000-000000000002',newId='00000000-0000-4000-8000-000000000003';
 const actor={id,email:'hq@example.test',display_name:'HQ',role:'HQ_ADMIN',active:true,permissions:[],user_branch_access:[]};let created=0;
 const fetcher=async(url,opts)=>{
  if(url.includes('/token?'))return Response.json({access_token:'token',user:{id}});
  if(url.includes('/logout?'))return new Response(null,{status:204});
  if(url.includes('/rest/v1/branches?'))return Response.json([{id:branch,code:'JITRA',name:'Jitra',active:true}]);
  const p=JSON.parse(opts.body);if(p.action==='create'){created++;return Response.json({id:newId,email:p.email},{status:201});}
  return Response.json({users:created?[actor,{id:newId,email:'staff@example.test',display_name:'New Staff',role:'BRANCH_STAFF',active:true,permissions:['VIEW_PO','SCAN'],user_branch_access:[]}]:[actor]});
 };
 const request=req('/api/management/po',{body:{app:'po',code:code(),source:{username:actor.email,password:'private-source-password'},payload:{action:'create',email:'staff@example.test',full_name:'New Staff',branch_id:branch,password:'temporary-password'}}});
 await assert.rejects(executePoManagement(request,e,s,cfg,'ref',fetcher),/creation not verified/);assert.equal(created,1);assert.ok(s.events.some(x=>x[1]==='management_outcome_unknown'));assert.ok(!s.events.some(x=>x[1]==='management_completed'));
});

test('School SSO is opt-in, MFA-session bound, source-key protected, single use and revoked by IAM logout',async()=>{
 const s=memory(),key='b'.repeat(64),account='00000000-0000-4000-8000-000000000001',settings={...env,IAM_SSO_SCHOOL_ENABLED:'true',IAM_SSO_SCHOOL_KEY:key,IAM_SSO_SCHOOL_ACCOUNT_ID:account};
 const grants=new Map(),links=new Map();
 s.issueSso=async v=>{assert.equal(v.account,account);assert.ok(s.sessions.has(v.ref));grants.set(v.hash,v);return true};
 s.exchangeSso=async v=>{const g=grants.get(v.hash);if(!g||g.challenge!==v.challenge||g.binding!==v.binding||!s.sessions.has(g.ref)||g.now+60000<=v.now)return null;grants.delete(v.hash);links.set(v.sessionHash,g);return s.sessions.get(g.ref).expires};
 s.checkSso=async v=>{const g=links.get(v.sessionHash);return !!g&&g.binding===v.binding&&s.sessions.has(g.ref)};
 const cookie=await login(s,settings),state='a'.repeat(64),verifier='c'.repeat(64),challenge=digest(verifier),body={state,challenge};
 const auth=(e=settings,c=cookie,headers={})=>handleIam(req('/api/sso/authorize',{body,cookie:c,headers}),e,s);
 assert.equal((await auth(env)).status,403);
 assert.equal((await auth(settings,'')).status,401);
 assert.equal((await auth(settings,cookie,{Origin:'https://evil.test'})).status,403);
 const dashboard=await (await handleIam(req('/api/dashboard',{cookie}),settings,s)).json();
 assert.equal(dashboard.apps.filter(a=>a.sso).length,1);assert.equal(dashboard.apps.find(a=>a.sso).id,'school');
 const response=await auth();assert.equal(response.status,200);
 const callback=new URL((await response.json()).callback);assert.equal(callback.origin,'https://hasani-school-purchase.pages.dev');assert.equal(callback.searchParams.get('state'),state);
 const grant=callback.searchParams.get('code'),sessionHash='d'.repeat(64);
 assert.ok(grants.has(digest(grant)));assert.ok(!grants.has(grant));
 const relay=(path,b,k=key,extra={},e=settings)=>handleIam(new Request(origin+'/iam/api/sso/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+k,...extra},body:JSON.stringify(b)}),e,s);
 const exchange={code:grant,verifier,sessionHash};
 assert.equal((await relay('exchange',exchange,'wrong')).status,403);
 assert.equal((await relay('exchange',exchange,key,{Origin:origin})).status,403);
 assert.equal((await relay('exchange',{...exchange,verifier:'e'.repeat(64)})).status,403);
 const ok=await relay('exchange',exchange);assert.equal(ok.status,200);assert.equal((await ok.json()).accountId,account);
 assert.equal((await relay('exchange',exchange)).status,403);
 assert.equal((await relay('check',{sessionHash})).status,200);
 assert.equal((await relay('check',{sessionHash},key,{}, {...settings,IAM_SSO_SCHOOL_ACCOUNT_ID:'00000000-0000-4000-8000-000000000002'})).status,403);
 await handleIam(req('/api/logout',{body:{},cookie}),settings,s);
 assert.equal((await relay('check',{sessionHash})).status,403);
});

test('Payroll SSO is independently bound; School credentials cannot redeem or inspect Payroll grants',async()=>{
 const s=memory(),schoolKey='b'.repeat(64),payrollKey='c'.repeat(64),schoolAccount='00000000-0000-4000-8000-000000000001',payrollAccount='payroll-owner';
 const e={...env,IAM_SSO_SCHOOL_ENABLED:'true',IAM_SSO_SCHOOL_KEY:schoolKey,IAM_SSO_SCHOOL_ACCOUNT_ID:schoolAccount,IAM_SSO_PAYROLL_ENABLED:'true',IAM_SSO_PAYROLL_KEY:payrollKey,IAM_SSO_PAYROLL_ACCOUNT_ID:payrollAccount};
 const grants=new Map(),links=new Map();
 s.issueSso=async g=>{grants.set(g.hash,g);return true};
 s.exchangeSso=async q=>{const g=grants.get(q.hash);if(!g||q.app!==g.app||q.binding!==g.binding||q.challenge!==g.challenge||!s.sessions.has(g.ref))return null;grants.delete(q.hash);links.set(q.sessionHash,g);return Date.now()+60000};
 s.checkSso=async q=>{const g=links.get(q.sessionHash);return !!g&&g.app===q.app&&g.binding===q.binding&&s.sessions.has(g.ref)};
 const cookie=await login(s,e),state='d'.repeat(64),verifier='e'.repeat(64),challenge=digest(verifier);
 const resp=await handleIam(req('/api/sso/payroll/authorize',{cookie,body:{state,challenge}}),e,s);assert.equal(resp.status,200);
 const callback=new URL((await resp.json()).callback);
 assert.equal(callback.origin,'https://hasanihub.onrender.com');assert.equal(callback.search,'?iam_sso=callback');
 const params=new URLSearchParams(callback.hash.slice(1));assert.equal(params.get('state'),state);assert.ok(!callback.search.includes(params.get('code')));
 const body={code:params.get('code'),verifier,sessionHash:'f'.repeat(64)};
 const call=(p,key,b,settings=e)=>handleIam(new Request(origin+'/iam/api/sso/'+p,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(b)}),settings,s);
 assert.equal((await call('exchange',schoolKey,body)).status,403);
 assert.equal((await call('payroll/exchange',schoolKey,body)).status,403);
 assert.equal((await call('payroll/exchange',payrollKey,body,{...e,IAM_SSO_PAYROLL_KEY:schoolKey})).status,403);
 const ok=await call('payroll/exchange',payrollKey,body);assert.equal(ok.status,200);assert.equal((await ok.json()).accountId,payrollAccount);
 assert.equal((await call('payroll/exchange',payrollKey,body)).status,403);
 assert.equal((await call('check',schoolKey,{sessionHash:body.sessionHash})).status,403);
 assert.equal((await call('payroll/check',payrollKey,{sessionHash:body.sessionHash})).status,200);
 const data=await (await handleIam(req('/api/dashboard',{cookie}),e,s)).json();
 assert.deepEqual(data.apps.filter(a=>a.sso).map(a=>a.id).sort(),['payroll','school']);
 await handleIam(req('/api/logout',{cookie,body:{}}),e,s);
 assert.equal((await call('payroll/check',payrollKey,{sessionHash:body.sessionHash})).status,403);
});

test('workspace native launcher requires IAM session, restricts destinations and records launch intent only',async()=>{
 const s=memory();
 assert.equal((await handleIam(req('/launch/po/native'),env,s)).status,401);
 const cookie=await login(s);
 for(const app of APPS){
  const r=await handleIam(req('/launch/'+app.id+'/native',{cookie}),env,s);
  assert.equal(r.status,303);assert.equal(r.headers.get('location'),app.url);assert.equal(r.headers.get('referrer-policy'),'no-referrer');
 }
 assert.equal(s.events.filter(e=>e[1]==='application_launch_requested').length,8);
 assert.ok(s.events.filter(e=>e[1]==='application_launch_requested').every(e=>e[3].includes('sign-in not verified')));
 for(const [path,headers] of [['/launch/po/native?redirect=https://evil.test',{}],['/launch/unknown/native',{}],['/launch/po/native',{'sec-fetch-site':'cross-site'}]]){
  const r=await handleIam(req(path,{cookie,headers}),env,s);assert.equal(r.status,400);assert.equal(r.headers.get('location'),null);
 }
 assert.equal((await handleIam(req('/launch/po/sso',{cookie}),env,s)).status,409);
 assert.equal((await handleIam(req('/launch/payroll/sso',{cookie}),env,s)).status,409);
 const pilot={...env,IAM_SSO_SCHOOL_ENABLED:'true',IAM_SSO_SCHOOL_KEY:'a'.repeat(64),IAM_SSO_SCHOOL_ACCOUNT_ID:'00000000-0000-4000-8000-000000000001',IAM_SSO_PAYROLL_ENABLED:'true',IAM_SSO_PAYROLL_KEY:'b'.repeat(64),IAM_SSO_PAYROLL_ACCOUNT_ID:'authorized-superadmin'};
 const school=await handleIam(req('/launch/school/sso',{cookie}),pilot,s);
 assert.equal(school.status,303);assert.equal(school.headers.get('location'),'https://hasani-school-purchase.pages.dev/api/auth/sso/start');
 const payroll=await handleIam(req('/launch/payroll/sso',{cookie}),pilot,s);
 assert.equal(payroll.status,303);assert.equal(payroll.headers.get('location'),'https://hasanihub.onrender.com/?iam_sso=start');
 assert.equal((await handleIam(req('/launch/po/sso',{cookie}),pilot,s)).status,409);
 await handleIam(req('/api/logout',{body:{},cookie}),env,s);
 assert.equal((await handleIam(req('/launch/po/native',{cookie}),env,s)).status,401);
});
