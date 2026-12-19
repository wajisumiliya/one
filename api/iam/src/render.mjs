import {Readable} from 'node:stream';
import {handleIam} from './index.mjs';
import {initIam,createStore} from './postgres.mjs';
import {authConfig,safeHeaders} from './security.mjs';
const ORIGIN='https://hasani-workspace-api.onrender.com';
// Scoped route mounted before the existing portal CORS/body parser. No existing
// authentication middleware, database schema, or unrelated route is changed.
export function installIam(app,pool,env=process.env){
 let initialized;
 const settings={...env,IAM_ORIGIN:ORIGIN},store=createStore(pool);
 app.use('/iam',async(req,res)=>{
  try{
   if(req.headers.host!==new URL(ORIGIN).host){res.status(403).set('Cache-Control','no-store').send('IAM host denied');return}
   if(req.path==='/'&&!req.originalUrl.startsWith('/iam/')){res.status(308).set('Cache-Control','no-store').set('Location','/iam/').end();return}
   // Fail closed without touching PostgreSQL when IAM has not been configured.
   if(settings.IAM_ENABLED !== 'true'){
    console.warn('[IAM] IAM_DISABLED');
   }
   try{
    authConfig(settings);
   }catch(e){
    if(settings.IAM_ENABLED === 'true'){
     console.error('[IAM] IAM_CONFIG_INVALID', {
      emailValid: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.IAM_ADMIN_EMAIL||''),
      hashValid: /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/.test(settings.IAM_PASSWORD_HASH||''),
      totpValid: /^[A-Z2-7]{32}$/.test(settings.IAM_TOTP_SECRET||'')
     });
    }
    throw e;
   }
   initialized??=initIam(pool).then(()=>{
    console.info('[IAM] IAM_READY');
   }).catch(e=>{
    initialized=undefined;
    const code=String(e?.code||'');
    console.error('[IAM] IAM_DB_INIT_FAILED',
     /^[A-Z0-9]{5}$/.test(code)?code:'UNKNOWN');
    throw e;
   });
   await initialized;
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):v);
   const target=ORIGIN+'/iam'+req.url;
   const request=new Request(target,{method:req.method,headers,...(!['GET','HEAD'].includes(req.method)?{body:Readable.toWeb(req),duplex:'half'}:{})});
   const result=await handleIam(request,settings,store);
   res.status(result.status);for(const [k,v] of result.headers)res.set(k,v);
   const bytes=Buffer.from(await result.arrayBuffer());res.end(bytes);
  }catch{
   // Do not disclose configuration, database errors or credentials.
   res.status(503);for(const [k,v] of safeHeaders({'Content-Type':'application/json; charset=utf-8'}))res.set(k,v);
   res.end(JSON.stringify({error:'IAM disabled or unavailable'}));
  }
 });
}
