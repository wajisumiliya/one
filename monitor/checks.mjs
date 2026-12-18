import { APP_NAMES, APP_IDS, APP_PATHS, BRANCH_ONLY } from '../api/monitor-contract.js';
export const API='https://hasani-workspace-api.onrender.com';
const PORTAL='https://www.hasanione.com';
const result=(key,state,reason,code=null,ms=0)=>({key,state,reason,code,ms});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const MAX_BODY=512*1024;
async function readBody(response){
 const reader=response.body?.getReader();
 if(!reader)return '';
 let bytes=0,parts=[];
 try{
  while(true){
   const {value,done}=await reader.read();if(done)break;
   bytes+=value.byteLength;if(bytes>MAX_BODY)throw Error('size');
   parts.push(value);
  }
  return Buffer.concat(parts.map(p=>Buffer.from(p))).toString('utf8');
 }finally{await reader.cancel().catch(()=>{})}
}
async function query(url,{fetcher=fetch,headers={},method='GET',body,follow=false}={}){
 const start=Date.now();let code=null;
 try{
  const origin=new URL(url).origin;const initial=new URL(url);const signal=AbortSignal.timeout(18000);
  for(let i=0;i<4;i++){
   const response=await fetcher(url,{method,headers,body,redirect:'manual',signal});
   code=response.status;
   if(code>=300&&code<400){
    const location=response.headers.get('location');await response.body?.cancel();
    if(!follow||!location)return {code,ms:Date.now()-start,reason:'redirect'};
    const next=new URL(location,url);
    // Only trailing-slash normalization on the same public application.
    if(next.origin!==origin||next.pathname.replace(/\/$/,'')!==initial.pathname.replace(/\/$/,'')||next.username||next.password)return {code,ms:Date.now()-start,reason:'redirect'};
    url=next.href;continue;
   }
   const text=await readBody(response);
   return {code,ms:Date.now()-start,response,text};
  }
  return {code,ms:Date.now()-start,reason:'redirect'};
 }catch(e){return {code,ms:Date.now()-start,reason:e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'unavailable'}}
}
function json(r){try{return JSON.parse(r.text)}catch{return null}}
function evaluate(key,r,valid){
 return result(key,valid?'pass':'fail',valid?'ok':r.reason||((r.code>=200&&r.code<300)?'invalid-response':'http'),r.code,r.ms);
}
const success=r=>r.code>=200&&r.code<300;
const isHtml=r=>success(r)&&/text\/html/i.test(r.response?.headers.get('content-type')||'')&&/<(?:html|!doctype html)\b/i.test(r.text||'')&&!/<title>\s*(?:404|not found|service unavailable|bad gateway|Hasani One\s*<)/i.test(r.text||'');
const allIds=a=>Array.isArray(a)&&APP_IDS.every(id=>a.some(x=>x.app_id===id||x.id===id));
// Report fixed missing/invalid header categories only, never raw header values.
// An enforcing CSP response header is distinct from report-only or HTML meta CSP.
// This is a baseline configuration check, not a proof of policy effectiveness.
export function securityHeaderReason(headers){
 const missing=[];
 const hsts=headers?.get('strict-transport-security')||'';
 const ages=hsts.split(';').map(v=>v.trim()).filter(v=>/^max-age(?:\s|=|$)/i.test(v));
 const age=ages.length===1&&/^max-age\s*=\s*(\d+)$/i.exec(ages[0]);
 if(!age||!Number.isFinite(Number(age[1]))||Number(age[1])<=0)missing.push('hsts');
 if(headers?.get('x-content-type-options')?.trim().toLowerCase()!=='nosniff')missing.push('nosniff');
 if(!headers?.get('content-security-policy')?.trim())missing.push('csp');
 return missing.length?'headers-'+missing.join('-'):'ok';
}
export const AUTH_TARGETS={
  1:{url:PORTAL+'/school/api/auth/session',secret:'SCHOOL_MONITOR_COOKIE',headers:v=>({Cookie:'__Host-hasani_school_purchase_session='+v}),valid:r=>success(r)&&typeof json(r)?.user?.id==='string'},
  7:{url:'https://hasaniworkhub.onrender.com/api/auth/me',secret:'PAYROLL_MONITOR_TOKEN',headers:v=>({Authorization:'Bearer '+v}),valid:r=>success(r)&&json(r)?.ok===true&&!!json(r)?.user}
};
export async function runChecks({env=process.env,fetcher=fetch,sleep=delay}={}){
 const q=(url,options={})=>query(url,{fetcher,...options});
 async function retry(fn){const initial=await fn();if(initial.state!=='fail')return initial;await sleep(2500);return fn()}
 const routes=await Promise.all(APP_PATHS.map(async(path,i)=>{
  let r;const route=await retry(async()=>{r=await q(PORTAL+path,{follow:true});return evaluate('route-'+(i+1),r,isHtml(r))});
  // Header checks are advisory: application-specific CSP policies differ.
  const reason=route.state!=='pass'?'unavailable':securityHeaderReason(r.response?.headers);
  const security=result('security-'+(i+1),route.state!=='pass'?'skipped':reason==='ok'?'pass':'warning',reason,r.code,r.ms);
  const authKey='auth-'+(i+1),spec=AUTH_TARGETS[i];
  let auth=result(authKey,'skipped',spec?'no-credential':'unsupported');
  if(spec&&env[spec.secret]){
   auth=await retry(async()=>{const a=await q(spec.url,{headers:spec.headers(env[spec.secret])});return evaluate(authKey,a,spec.valid(a))});
  }
  return [route,security,auth];
 }));
 const publicChecks=[
  ['api-health','/api/health',r=>success(r)&&json(r)?.ok===true],
  ['api-public','/api/public',r=>success(r)&&allIds(json(r)?.apps)],
  ['api-command','/api/command-status',r=>success(r)&&allIds(json(r)?.apps)],
  ['api-presence','/api/authenticated-online',r=>success(r)&&allIds(json(r)?.apps)],
  ['api-auth-guard','/api/admin/presence/command-health',r=>r.code===401]
 ];
 const checks=routes.flat();
 checks.push(...await Promise.all(publicChecks.map(([key,path,validate])=>retry(async()=>{const r=await q(API+path);return evaluate(key,r,validate(r))}))));
 let branches=null,branchAPI=result('api-branch','skipped','no-credential');
 if(env.WORKSPACE_MONITOR_KEY){
  branchAPI=await retry(async()=>{
   const r=await q(API+'/api/monitor/branches',{headers:{Authorization:'Bearer '+env.WORKSPACE_MONITOR_KEY}});
   branches=json(r)?.apps;return evaluate('api-branch',r,success(r)&&allIds(branches));
  });
 }
 checks.push(branchAPI);
 APP_IDS.forEach((id,i)=>{
  const key='branch-'+(i+1);
  if(!BRANCH_ONLY.has(i))return checks.push(result(key,'skipped','not-applicable'));
  if(branchAPI.state!=='pass')return checks.push(result(key,'skipped',branchAPI.reason==='no-credential'?'no-credential':'unavailable'));
  const state=branches.find(a=>a.app_id===id)?.status;
  const mapped={fresh:['pass','ok'],stale:['warning','stale'],awaiting:['warning','awaiting'],not_configured:['warning','not-configured'],unavailable:['skipped','unsupported']};
  checks.push(result(key,...(mapped[state]||['warning','invalid-response'])));
 });
 return {checked_at:new Date().toISOString(),run_id:env.GITHUB_RUN_ID||'0',checks,incidents:[]};
}
export function label(key){
 const match=/^(route|security|auth|branch)-(\d)$/.exec(key);
 return match?APP_NAMES[Number(match[2])-1]+' / '+match[1]:key;
}
export async function publish(report,env=process.env,fetcher=fetch){
 if(!env.WORKSPACE_MONITOR_KEY)return false;
 const r=await query(API+'/api/monitor/report',{fetcher,method:'POST',headers:{Authorization:'Bearer '+env.WORKSPACE_MONITOR_KEY,'Content-Type':'application/json'},body:JSON.stringify(report)});
 if(r.code!==204)throw Error('Monitor report delivery failed');
 return true;
}
