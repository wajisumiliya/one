import {HttpError,digest,ticket,validTicket,equalSecret,readJson} from './security.mjs';
const source='https://hasani-school-purchase.pages.dev';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function config(env){
 const key=env.IAM_SSO_SCHOOL_KEY,account=env.IAM_SSO_SCHOOL_ACCOUNT_ID;
 if(env.IAM_SSO_SCHOOL_ENABLED!=='true'||!validTicket(key)||typeof account!=='string'||!uuid.test(account)||
  Object.entries(env).some(([name,value])=>name!=='IAM_SSO_SCHOOL_KEY'&&name.endsWith('_KEY')&&value===key))return null;
 return {key,account,binding:digest(key+':'+account)};
}
export function schoolSso(env){return config(env)?{startUrl:source+'/api/auth/sso/start'}:null}
function requireConfig(env){const c=config(env);if(!c)throw new HttpError(403,'School Purchase single sign-on disabled');return c}
function fields(body,names){return body&&Object.keys(body).sort().join(',')===names&&Object.values(body).every(validTicket)}
export async function authorizeSso(req,env,store,cfg,ref){
 const c=requireConfig(env),body=await readJson(req,1024);
 if(!fields(body,'challenge,state'))throw new HttpError(400,'Invalid SSO request');
 const raw=ticket(),now=Date.now();
 if(!await store.issueSso({hash:digest(raw),ref,actor:cfg.email,version:cfg.version,...c,challenge:body.challenge,now}))throw new HttpError(401,'IAM session expired');
 const callback=new URL(source+'/api/auth/sso/callback');
 callback.searchParams.set('code',raw);callback.searchParams.set('state',body.state);
 return {callback:callback.href};
}
export async function sourceSso(req,env,store,cfg,path){
 const c=requireConfig(env);
 if(req.method!=='POST')throw new HttpError(405,'Method not allowed');
 if(req.headers.has('origin')||req.headers.has('cookie')||!equalSecret(req.headers.get('authorization')||'','Bearer '+c.key))throw new HttpError(403,'Source relay denied');
 const body=await readJson(req,1024),now=Date.now(),base={actor:cfg.email,version:cfg.version,account:c.account,binding:c.binding,now};
 if(path==='/api/sso/exchange'){
  if(!fields(body,'code,sessionHash,verifier'))throw new HttpError(400,'Invalid SSO exchange');
  const expiresAt=await store.exchangeSso({...base,hash:digest(body.code),challenge:digest(body.verifier),sessionHash:body.sessionHash});
  if(!expiresAt)throw new HttpError(403,'SSO grant invalid or expired');
  return {accountId:c.account,expiresAt};
 }
 if(!fields(body,'sessionHash'))throw new HttpError(400,'Invalid SSO session');
 if(!await store.checkSso({...base,sessionHash:body.sessionHash}))throw new HttpError(403,'SSO session revoked or expired');
 return {accountId:c.account};
}
