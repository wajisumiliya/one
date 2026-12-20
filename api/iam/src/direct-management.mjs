import {HttpError,digest,ticket,equalSecret,validTicket,readJson,matchTotp} from './security.mjs';
const endpoint='https://hasani-school-purchase.pages.dev/api/admin/iam-management';
export const directActions=Object.freeze(['create','edit','reset-password','activate','deactivate','branch']);
export const directConfigured=env=>/^[a-f0-9]{64}$/.test(env.IAM_MANAGEMENT_SCHOOL_KEY||'')&&env.IAM_MANAGEMENT_SCHOOL_KEY!==env.SYNC_SCHOOL_KEY;
const fields={list:['action'],create:['action','branch_id','email','full_name','password'],edit:['action','full_name','email','user_id'],'reset-password':['action','password','user_id'],branch:['action','branch_id','user_id'],activate:['action','user_id'],deactivate:['action','user_id']};
export async function claimManagement(req,env,store){
 if(!directConfigured(env)||req.method!=='POST'||req.headers.has('origin')||req.headers.has('cookie')||!equalSecret(req.headers.get('authorization')?.slice(7),env.IAM_MANAGEMENT_SCHOOL_KEY)||!req.headers.get('authorization')?.startsWith('Bearer '))throw new HttpError(403,'Management claim denied');
 const b=await readJson(req,512);
 if(!b||Object.keys(b).sort().join(',')!=='nonce,payloadDigest'||!validTicket(b.nonce)||!validTicket(b.payloadDigest))throw new HttpError(400,'Invalid claim');
 if(!await store.claimManagement(digest(b.nonce+':'+b.payloadDigest),Date.now()))throw new HttpError(409,'Expired or used authorization');
 return {ok:true};
}
export async function executeManagement(req,env,store,cfg,sessionRef,fetcher=fetch){
 if(!directConfigured(env))throw new HttpError(409,'School management connection not configured');
 const b=await readJson(req,4096);
 if(!b||Object.keys(b).sort().join(',')!=='app,code,payload'||b.app!=='school'||!b.payload||typeof b.payload!=='object'||Array.isArray(b.payload))throw new HttpError(400,'Invalid management request');
 const p=b.payload,action=p.action;
 if(!Object.hasOwn(fields,action)||Object.keys(p).sort().join(',')!==fields[action].slice().sort().join(',')||Object.values(p).some(v=>typeof v!=='string'||v.length>512))throw new HttpError(400,'Unsupported management action');
 const mutating=action!=='list',now=Date.now();
 if(mutating){
  if(!await store.rate(cfg.email,now))throw new HttpError(429,'Too many authentication attempts; wait 15 minutes');
  const step=matchTotp(cfg.secret,b.code,now);
  if(step===null||!await store.stepUp(cfg.email,cfg.version,sessionRef,step,now))throw new HttpError(403,'Enter a fresh unused authenticator code');
 }else if(b.code!=='')throw new HttpError(400,'Unexpected code');
 const nonce=ticket();
 await store.issueManagement(digest(nonce+':'+digest(JSON.stringify(p))),cfg.email,now,action);
 let response;
 try{response=await fetcher(endpoint,{method:'POST',headers:{Authorization:'Bearer '+env.IAM_MANAGEMENT_SCHOOL_KEY,'Content-Type':'application/json'},body:JSON.stringify({nonce,payload:p}),redirect:'error',signal:AbortSignal.timeout(15000)});}
 catch{await store.log(cfg.email,'management_outcome_unknown','school',action);throw new HttpError(502,'Source result unknown. Refresh account records before retrying.');}
 if(!response.ok){await store.log(cfg.email,'management_source_rejected','school',action+' · HTTP '+response.status);const guidance={403:'Check matching management keys, delegated administrator and one-time claim authorization.',404:'Deploy the School Purchase management endpoint and verify the production route.',409:'Account or authorization state changed; refresh first.',429:'Source rate limit reached; wait before retrying.',503:'Check production management secret, administrator email, database binding and maintenance mode.'};throw new HttpError(502,'School Purchase rejected '+action+' (HTTP '+response.status+'). '+(guidance[response.status]||'Check source deployment and logs; refresh before retrying.'));}
 if(action==='list'){
  let r;try{r=await response.json()}catch{throw new HttpError(502,'Invalid source response')}
  if(!Array.isArray(r?.accounts)||!Array.isArray(r?.branches)||r.accounts.some(x=>!x||typeof x.id!=='string'||typeof x.full_name!=='string'||typeof x.email!=='string')||r.branches.some(x=>!x||typeof x.id!=='string'||typeof x.name!=='string'))throw new HttpError(502,'Invalid source response');
  return {accounts:r.accounts.map(({id,full_name,email,branch_id,is_active})=>({id,full_name,email,branch_id,is_active})),branches:r.branches.map(({id,name})=>({id,name}))};
 }
 let outcome;try{outcome=await response.json()}catch{}
 const id=outcome?.data?.id;
 if(typeof id!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||(action!=='create'&&id!==p.user_id)){await store.log(cfg.email,'management_outcome_unknown','school',action);throw new HttpError(502,'Source result not verified. Refresh before retrying.')}
 await store.log(cfg.email,'management_completed','school',action);return {ok:true};
}
