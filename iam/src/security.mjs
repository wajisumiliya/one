export class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const utf8=new TextEncoder();
export const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',utf8.encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
export const ticket=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
export async function equalSecret(a,b){
 if(typeof a!=='string'||typeof b!=='string'||b.length<32||a.length>512)return false;
 const x=await digest(a),y=await digest(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0;
}
function decode(s){if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error();return Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))}
const parse=s=>JSON.parse(new TextDecoder().decode(decode(s)));
export async function verifyAccess(request,env,fetcher=fetch,now=Math.floor(Date.now()/1000)){
 try{
  const issuer=env.ACCESS_ISSUER, aud=env.ACCESS_AUD;
  if(!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)||!/^[a-f0-9]{64}$/i.test(aud))throw Error();
  const raw=request.headers.get('Cf-Access-Jwt-Assertion')||'';
  if(raw.length>16000)throw Error();
  const parts=raw.split('.');if(parts.length!==3)throw Error();
  const [h,p,s]=parts,header=parse(h),claims=parse(p);
  if(header.alg!=='RS256'||typeof header.kid!=='string'||header.kid.length>128||header.jku||header.jwk||header.x5u)throw Error();
  if(claims.iss!==issuer||!Array.isArray(claims.aud)||!claims.aud.includes(aud)||claims.type!=='app'||!Number.isInteger(claims.exp)||claims.exp<=now||!Number.isInteger(claims.iat)||claims.iat>now+30||claims.iat<now-3600||claims.exp-claims.iat>3600||(claims.nbf!==undefined&&(!Number.isInteger(claims.nbf)||claims.nbf>now)))throw Error();
  // Require explicit IdP MFA evidence. Unavailable AMR is a denial, never a fallback.
  if(!Array.isArray(claims.amr)||!claims.amr.includes('mfa')||typeof claims.sub!=='string'||!claims.sub||typeof claims.email!=='string')throw Error();
  const email=claims.email.trim().toLowerCase();
  const allowed=String(env.IAM_ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(!allowed.includes(email))throw Error();
  const resp=await fetcher(issuer+'/cdn-cgi/access/certs',{redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!resp.ok)throw Error();
  const keys=(await resp.json()).keys;
  const key=keys?.find(k=>k.kid===header.kid&&k.kty==='RSA'&&k.alg==='RS256'&&k.use==='sig');
  if(!key)throw Error();
  const pub=await crypto.subtle.importKey('jwk',key,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  if(!await crypto.subtle.verify('RSASSA-PKCS1-v1_5',pub,decode(s),utf8.encode(h+'.'+p)))throw Error();
  return {email,sessionRef:await digest(claims.sub+':'+claims.iat+':'+aud)};
 }catch{throw new HttpError(403,'IAM access denied. Valid Super Admin MFA session required.')}
}
export async function readJson(req,max=1000000){
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))throw new HttpError(415,'JSON required');
 if(Number(req.headers.get('content-length'))>max)throw new HttpError(413,'Request too large');
 const reader=req.body?.getReader();if(!reader)throw new HttpError(400,'Missing input');
 let length=0,chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>max){await reader.cancel();throw new HttpError(413,'Request too large')}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(length);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))}catch{throw new HttpError(400,'Invalid JSON')}
}
export function sameOrigin(req,env){if(req.headers.get('origin')!==env.IAM_ORIGIN)throw new HttpError(403,'Origin denied')}
export function safeHeaders(headers={}){
 return new Headers({...headers,'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",'X-Robots-Tag':'noindex, nofollow','Strict-Transport-Security':'max-age=31536000'});
}
