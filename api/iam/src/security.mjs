import {createHash,randomBytes,timingSafeEqual,scrypt,createHmac} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
export class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
export const digest=v=>createHash('sha256').update(v).digest('hex');
export const ticket=()=>randomBytes(32).toString('hex');
export function equalSecret(a,b){
 if(typeof a!=='string'||typeof b!=='string'||b.length<32||a.length>512)return false;
 return timingSafeEqual(Buffer.from(digest(a),'hex'),Buffer.from(digest(b),'hex'));
}
export const validTicket=t=>typeof t==='string'&&/^[a-f0-9]{64}$/.test(t);
const HASH=/^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
export async function passwordHash(password,salt=randomBytes(16).toString('hex')){
 if(typeof password!=='string'||password.length<16||password.length>512)throw Error('Use a unique password of at least 16 characters.');
 const key=await derive(password,Buffer.from(salt,'hex'),64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return 'scrypt$'+salt+'$'+key.toString('hex');
}
export async function verifyPassword(password,hash){
 if(typeof password!=='string'||password.length>512||!HASH.test(hash||''))return false;
 const [,salt,expected]=HASH.exec(hash);
 const actual=await derive(password,Buffer.from(salt,'hex'),64,{N:32768,r:8,p:1,maxmem:64*1024*1024});
 return timingSafeEqual(actual,Buffer.from(expected,'hex'));
}
const B32='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes){
 let n=0,bits=0,result='';for(const byte of bytes){n=(n<<8)|byte;bits+=8;while(bits>=5){bits-=5;result+=B32[(n>>>bits)&31]}}
 if(bits)result+=B32[(n<<(5-bits))&31];return result;
}
function decodeBase32(value){
 if(!/^[A-Z2-7]{32}$/.test(value||''))throw Error('Invalid authenticator secret.');
 let n=0,bits=0,bytes=[];for(const char of value){n=(n<<5)|B32.indexOf(char);bits+=5;if(bits>=8){bits-=8;bytes.push((n>>>bits)&255)}}
 return Buffer.from(bytes);
}
export function totp(secret,step){
 const key=decodeBase32(secret);const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const hash=createHmac('sha1',key).update(counter).digest(),i=hash[19]&15;
 return String((hash.readUInt32BE(i)&0x7fffffff)%1000000).padStart(6,'0');
}
export function matchTotp(secret,code,now=Date.now()){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000);
 for(const candidate of [step,step-1,step+1])if(candidate>=0&&timingSafeEqual(Buffer.from(totp(secret,candidate)),Buffer.from(code)))return candidate;
 return null;
}
export function authConfig(env){
 if(env.IAM_ENABLED!=='true'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(env.IAM_ADMIN_EMAIL||'')||!HASH.test(env.IAM_PASSWORD_HASH||'')||!/^[A-Z2-7]{32}$/.test(env.IAM_TOTP_SECRET||''))throw new HttpError(503,'IAM is disabled or not configured.');
 return {email:env.IAM_ADMIN_EMAIL.trim().toLowerCase(),hash:env.IAM_PASSWORD_HASH,secret:env.IAM_TOTP_SECRET,version:digest([env.IAM_ADMIN_EMAIL.toLowerCase(),env.IAM_PASSWORD_HASH,env.IAM_TOTP_SECRET].join('\0'))};
}
export const COOKIE='__Secure-hasani_iam_session';
export function cookieValue(req){
 const values=(req.headers.get('cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));
 const raw=values.length===1?values[0].slice(COOKIE.length+1):'';
 return validTicket(raw)?raw:null;
}
export function sessionCookie(raw,maxAge=3600){return COOKIE+'='+raw+'; Path=/iam; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge}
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
