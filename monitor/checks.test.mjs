import test from 'node:test';
import assert from 'node:assert/strict';
import {runChecks,publish,API,securityHeaderReason} from './checks.mjs';
import {APP_IDS,APP_PATHS,CHECK_KEYS,validateReport,createReportStore,monitorAuthorized} from '../api/monitor-contract.js';
import {TARGETS} from '../api/command-centre.js';
// Independently record the public launch paths verified in the live portal.
const LIVE_PATHS=['/po','/school/','/quotation/','/order','/uniform','/assets','/fleet/','/payroll'];
const data=APP_IDS.map(app_id=>({app_id,status:'fresh'}));
const j=(value,status=200)=>Response.json(value,{status});
const html=()=>new Response('<!doctype html><html><title>Application</title></html>',{headers:{'Content-Type':'text/html','strict-transport-security':'max-age=31536000','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'"}});
const fake=async (url,opts)=>{
 const {pathname,origin}=new URL(url);
 if(pathname==='/api/monitor/branches'){assert.equal(opts.headers.Authorization,'Bearer '+ 'k'.repeat(32));return j({apps:data})}
 if(pathname==='/api/health')return j({ok:true});
 if(['/api/public','/api/command-status','/api/authenticated-online'].includes(pathname))return j({apps:data});
 if(pathname==='/api/admin/presence/command-health')return j({},401);
 if(pathname==='/school/api/auth/session'){assert.equal(opts.headers.Cookie,'__Host-hasani_school_purchase_session=demo');return j({user:{id:'id',email:'PRIVATE'}})}
 if(pathname==='/api/auth/me'){assert.equal(origin,'https://hasaniworkhub.onrender.com');return j({ok:true,user:{id:'id'},dataAccessToken:'PRIVATE'})}
 if(LIVE_PATHS.includes(pathname))return html();
 throw Error('Unexpected URL');
};
const env={WORKSPACE_MONITOR_KEY:'k'.repeat(32),SCHOOL_MONITOR_COOKIE:'demo',PAYROLL_MONITOR_TOKEN:'demo',GITHUB_RUN_ID:'123'};
const run=opts=>runChecks({fetcher:fake,env,sleep:async()=>{},...opts});
test('both monitoring systems use the verified canonical portal routes',()=>{
 assert.deepEqual(APP_PATHS,LIVE_PATHS);
 assert.deepEqual(APP_IDS.map(id=>TARGETS[id]),LIVE_PATHS.map(path=>'https://www.hasanione.com'+path));
});
test('all eight routes, fixed APIs, optional auth, and scoped branches produce sanitized report',async()=>{
 const r=await run();assert.equal(r.checks.length,CHECK_KEYS.size);assert.ok(validateReport(r));
 assert.equal(r.checks.filter(c=>c.key.startsWith('route')&&c.state==='pass').length,8);
 assert.equal(r.checks.find(c=>c.key==='auth-2').state,'pass');
 assert.equal(r.checks.find(c=>c.key==='auth-8').state,'pass');
 assert.equal(r.checks.find(c=>c.key==='branch-3').reason,'not-applicable');
 assert.equal(r.checks.find(c=>c.key==='branch-6').reason,'not-applicable');
 assert.equal(r.checks.find(c=>c.key==='branch-7').reason,'not-applicable');
 assert.ok(!JSON.stringify(r).includes('PRIVATE'));
});
test('missing credentials skip checks with no secret requests',async()=>{
 const r=await run({env:{}});
 assert.equal(r.checks.find(c=>c.key==='auth-2').reason,'no-credential');
 assert.equal(r.checks.find(c=>c.key==='api-branch').state,'skipped');
});
test('redirect is not followed across apps or external hosts; failure retries',async()=>{
 let attempts=0;
 const r=await run({fetcher:async(url,options)=>{
  if(url.endsWith('/po')){attempts++;return new Response(null,{status:302,headers:{location:'https://evil.example/'}})}
  return fake(url,options);
 }});
 assert.equal(attempts,2);assert.equal(r.checks.find(c=>c.key==='route-1').reason,'redirect');
});
test('a portal fallback and stale branch report are not a pass',async()=>{
 const r=await run({fetcher:async(url,options)=>{
  if(url.endsWith('/po'))return new Response('<html><title>Hasani One</title></html>',{headers:{'Content-Type':'text/html'}});
  if(url.endsWith('/api/monitor/branches'))return j({apps:data.map(x=>({...x,status:'stale'}))});
  return fake(url,options);
 }});
 assert.equal(r.checks.find(c=>c.key==='route-1').state,'fail');
 assert.equal(r.checks.find(c=>c.key==='branch-1').state,'warning');
});
test('report authorization, expiry, replay and strict schema',async()=>{
 const r=await run(),now=Date.parse(r.checked_at),store=createReportStore();
 assert.equal(monitorAuthorized('Bearer '+env.WORKSPACE_MONITOR_KEY,env.WORKSPACE_MONITOR_KEY),true);
 assert.equal(monitorAuthorized('Bearer wrong',env.WORKSPACE_MONITOR_KEY),false);
 assert.equal(monitorAuthorized('Bearer short','short'),false);
 assert.equal(store.read(now).status,'awaiting');assert.equal(store.accept(r,now),true);
 assert.equal(store.accept(r,now),false);assert.equal(store.read(now).status,'fresh');
 assert.equal(store.read(now+46*60_000).status,'stale');
 assert.equal(validateReport({...r,checks:r.checks.map((x,i)=>i===0?{...x,email:'secret'}:x)},now),null);
 assert.equal(validateReport({...r,checks:[...r.checks.slice(1),r.checks[1]]},now),null);
 assert.equal(validateReport(r,now+46*60_000),null);
});
test('publish only to fixed Render endpoint with dedicated credential',async()=>{
 const r=await run();
 assert.equal(await publish(r,env,async(url,opts)=>{assert.equal(url,API+'/api/monitor/report');assert.equal(opts.redirect,'manual');assert.equal(opts.method,'POST');return new Response(null,{status:204})}),true);
 await assert.rejects(publish(r,env,async()=>new Response(null,{status:302,headers:{location:'https://evil.example'}})));
});
import {transition} from './incidents.mjs';
test('incident transitions deduplicate failures, preserve unknowns and notify recovery once',()=>{
 const at=new Date().toISOString(),row=(state)=>[{key:'route-1',state}];
 let s=transition({},row('fail'),at);assert.deepEqual(s.opened,['route-1']);
 s=transition(s,row('fail'),at);assert.equal(s.opened.length,0);
 s=transition(s,row('skipped'),at);assert.equal(s.recovered.length,0);assert.deepEqual(s.open,['route-1']);
 s=transition(s,row('pass'),at);assert.deepEqual(s.recovered,['route-1']);assert.equal(s.open.length,0);assert.equal(s.history.length,2);
 s=transition(s,row('pass'),at);assert.equal(s.recovered.length,0);
});

test('security header findings identify exact missing or inactive response headers',()=>{
 const good={'strict-transport-security':'max-age=31536000; includeSubDomains','x-content-type-options':'nosniff','content-security-policy':"default-src 'self'"};
 assert.equal(securityHeaderReason(new Headers(good)),'ok');
 const names=['strict-transport-security','x-content-type-options','content-security-policy'];
 const ids=['hsts','nosniff','csp'];
 for(let mask=1;mask<8;mask++){
  const h=new Headers(good),missing=[];
  names.forEach((name,i)=>{if(mask&(1<<i)){h.delete(name);missing.push(ids[i])}});
  assert.equal(securityHeaderReason(h),'headers-'+missing.join('-'));
 }
 assert.equal(securityHeaderReason(new Headers({...good,'strict-transport-security':'max-age=0'})),'headers-hsts');
 assert.equal(securityHeaderReason(new Headers({...good,'strict-transport-security':'max-age=86400; max-age=1'})),'headers-hsts');
 assert.equal(securityHeaderReason(new Headers({...good,'strict-transport-security':'includeSubDomains; max-age=86400'})),'ok');
 assert.equal(securityHeaderReason(new Headers({...good,'x-content-type-options':'invalid'})),'headers-nosniff');
 const reportOnly=new Headers(good);reportOnly.delete('content-security-policy');reportOnly.set('content-security-policy-report-only',"default-src 'self'");
 assert.equal(securityHeaderReason(reportOnly),'headers-csp');
});
test('exact header warning survives the strict report validator without raw headers',async()=>{
 const r=await run({fetcher:async(url,opts)=>{
  if(url.endsWith('/po'))return new Response('<html><title>Application</title></html>',{headers:{'content-type':'text/html','x-content-type-options':'nosniff','content-security-policy-report-only':"default-src 'self'"}});
  return fake(url,opts);
 }});
 const finding=r.checks.find(c=>c.key==='security-1');
 assert.equal(finding.state,'warning');assert.equal(finding.reason,'headers-hsts-csp');
 assert.ok(validateReport(r));
 assert.ok(!JSON.stringify(r).includes('default-src'));
});
