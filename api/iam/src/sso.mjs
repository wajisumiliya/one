import {HttpError,digest,ticket,validTicket,equalSecret,readJson} from './security.mjs';
const sources=Object.freeze({
 school:{name:'School Purchase',start:'https://hasani-school-purchase.pages.dev/api/auth/sso/start',callback:'https://hasani-school-purchase.pages.dev/api/auth/sso/callback',account:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/},
 payroll:{name:'Payroll',start:'https://hasanihub.onrender.com/?iam_sso=start',callback:'https://hasanihub.onrender.com/?iam_sso=callback',account:/^[A-Za-z0-9][A-Za-z0-9._@+-]{0,119}$/}
});
export const ssoApps=Object.freeze(Object.keys(sources));
function config(env,app){
 const source=sources[app];if(!source)return null;
 const prefix='IAM_SSO_'+app.toUpperCase(),key=env[prefix+'_KEY'],account=env[prefix+'_ACCOUNT_ID'];
 if(env[prefix+'_ENABLED']!=='true'||!validTicket(key)||typeof account!=='string'||!source.account.test(account)||
  Object.entries(env).some(([name,value])=>name!==prefix+'_KEY'&&name.endsWith('_KEY')&&value===key))return null;
 return {app,key,account,binding:digest((app==='school'?'':app+':')+key+':'+account)};
}
export function appSso(env,app){return config(env,app)?{startUrl:sources[app].start}:null}
function requireConfig(env,app){const c=config(env,app);if(!c)throw new HttpError(403,'Application single sign-on disabled');return c}
function fields(body,names){return body&&Object.keys(body).sort().join(',')===names&&Object.values(body).every(validTicket)}
export async function authorizeSso(req,env,store,cfg,ref,app='school'){
 const c=requireConfig(env,app),body=await readJson(req,1024);
 if(!fields(body,'challenge,state'))throw new HttpError(400,'Invalid SSO request');
 const raw=ticket(),now=Date.now();
 if(!await store.issueSso({hash:digest(raw),ref,actor:cfg.email,version:cfg.version,...c,challenge:body.challenge,now}))throw new HttpError(401,'IAM session expired');
 const callback=new URL(sources[app].callback);
 const params=new URLSearchParams({code:raw,state:body.state});
 if(app==='payroll')callback.hash=params.toString();else for(const [k,v] of params)callback.searchParams.set(k,v);
 return {callback:callback.href};
}
export async function sourceSso(req,env,store,cfg,path,app='school'){
 const c=requireConfig(env,app);
 if(req.method!=='POST')throw new HttpError(405,'Method not allowed');
 if(req.headers.has('origin')||req.headers.has('cookie')||!equalSecret(req.headers.get('authorization')||'','Bearer '+c.key))throw new HttpError(403,'Source relay denied');
 const body=await readJson(req,1024),now=Date.now(),base={app,actor:cfg.email,version:cfg.version,account:c.account,binding:c.binding,now};
 if(path.endsWith('/exchange')){
  if(!fields(body,'code,sessionHash,verifier'))throw new HttpError(400,'Invalid SSO exchange');
  const expiresAt=await store.exchangeSso({...base,hash:digest(body.code),challenge:digest(body.verifier),sessionHash:body.sessionHash});
  if(!expiresAt)throw new HttpError(403,'SSO grant invalid or expired');
  return {accountId:c.account,expiresAt};
 }
 if(!fields(body,'sessionHash'))throw new HttpError(400,'Invalid SSO session');
 if(!await store.checkSso({...base,sessionHash:body.sessionHash}))throw new HttpError(403,'SSO session revoked or expired');
 return {accountId:c.account};
}
