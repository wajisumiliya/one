import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {generateKeyPairSync,sign} from 'node:crypto';
import worker from '../src/index.mjs';
import {verifyAccess,readJson} from '../src/security.mjs';
import {normalizeRows,summarize} from '../src/registry.mjs';
import {APPS} from '../src/catalog.mjs';
import {excel} from '../src/xlsx.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),alg:'RS256',use:'sig',kid:'test-key'};
const origin='https://iam.hasanione.com',issuer='https://test.cloudflareaccess.com',aud='a'.repeat(64);
const env={IAM_ORIGIN:origin,ACCESS_ISSUER:issuer,ACCESS_AUD:aud,IAM_ADMIN_EMAILS:'owner@example.test',SYNC_SCHOOL_KEY:'s'.repeat(64),SYNC_PO_KEY:'p'.repeat(64)};
const valid={iss:issuer,aud:[aud],type:'app',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+900,sub:'test-sub',email:'owner@example.test',amr:['pwd','mfa']};
const base64=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
function jwt(claims={},header={}){const data=base64({alg:'RS256',kid:'test-key',...header})+'.'+base64({...valid,...claims});return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url')}
const fetcher=async url=>{assert.equal(url,issuer+'/cdn-cgi/access/certs');return Response.json({keys:[jwk]})};
const admin=(path,opts={})=>new Request(origin+path,{...opts,headers:{'Cf-Access-Jwt-Assertion':jwt(),...opts.headers}});
const post=(path,body,headers={})=>admin(path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const account={username:'admin@example.test',name:'Test',role:'admin',branch:'HQ',active:true};
function database(){
 const d=new DatabaseSync(':memory:');d.exec(readFileSync(new URL('../migrations/0001_registry.sql',import.meta.url),'utf8'));
 const wrap=(sql,args=[])=>({sql,args,bind(...v){return wrap(sql,v)},async first(){return d.prepare(sql).get(...args)??null},async all(){return {results:d.prepare(sql).all(...args)}},async run(){return d.prepare(sql).run(...args)}});
 return {prepare:wrap,async batch(stmts){d.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await s.run());d.exec('COMMIT');return r}catch(e){d.exec('ROLLBACK');throw e}},d};
}
test('audit baseline matches 8/285/17/264/21',()=>{assert.equal(APPS.length,8);for(const [k,n] of Object.entries({total:285,admins:17,active:264,inactive:21}))assert.equal(APPS.reduce((a,x)=>a+x[k],0),n)});
test('JWT verifies signature and MFA, rejects wrong identity, audience, issuer, algorithm, age and service token',async()=>{
 const validReq=admin('/');
 assert.equal((await verifyAccess(validReq,env,fetcher)).email,valid.email);
 for(const [claims,header] of [[{amr:['pwd']},{}],[{email:'other@example.test'},{}],[{aud:['wrong']},{}],[{iss:'https://evil.example'},{}],[{exp:0},{}],[{iat:valid.iat-4000},{}],[{type:'service'},{}],[{}, {alg:'none'}],[{}, {jku:'https://evil.example'}]]){
  const r=new Request(origin,{headers:{'Cf-Access-Jwt-Assertion':jwt(claims,header)}});
  await assert.rejects(verifyAccess(r,env,fetcher),/access denied/);
 }
 const forged=jwt().replace(/.$/,x=>x==='a'?'b':'a'); // ensure signature bytes are altered, not merely base64 padding bits
 const parts=forged.split('.');parts[2]=(parts[2][0]==='a'?'b':'a')+parts[2].slice(1);
 await assert.rejects(verifyAccess(new Request(origin,{headers:{'Cf-Access-Jwt-Assertion':parts.join('.')}}),env,fetcher),/access denied/);
});
test('registry accepts only minimal allowlisted fields and rejects duplicate identities or uncertain live rows',()=>{
 assert.deepEqual(summarize(normalizeRows([account],true)),{total:1,admins:1,active:1,inactive:0,unknown:0});
 for(const entry of [{...account,password:'x'},{...account,token:'x'},{...account,username:''},{...account,active:null}])assert.throws(()=>normalizeRows([entry],true));
 assert.throws(()=>normalizeRows([account,{...account,username:account.username.toUpperCase()}],true));
});
test('body size bounded even without Content-Length',async()=>{await assert.rejects(readJson(new Request(origin,{method:'POST',headers:{'Content-Type':'application/json'},body:'{"x":"'+('a'.repeat(1000))+'"}'}),100),/too large/)});
test('end-to-end D1 routes: auth, origin, scope, ticket binding, replay, separate imports and live, disabled mutation',async()=>{
 const old=globalThis.fetch;globalThis.fetch=fetcher;
 const db=database(),e={...env,IAM:db};try{
  let r=await worker.fetch(new Request(origin+'/api/dashboard'),e);assert.equal(r.status,403);
  r=await worker.fetch(new Request('https://wrong.example/api/dashboard'),e);assert.equal(r.status,403);
  r=await worker.fetch(post('/api/import',{app:'school',accounts:[account]},{Origin:'https://evil.example'}),e);assert.equal(r.status,403);
  r=await worker.fetch(post('/api/import',{app:'school',accounts:[account]}),e);assert.equal(r.status,200);
  r=await worker.fetch(post('/api/ticket',{app:'fleet'}),e);assert.equal(r.status,409);
  r=await worker.fetch(post('/api/ticket',{app:'school'}),e);assert.equal(r.status,200);const {ticket}=await r.json();
  const ingress=(app,key,body,additional={})=>new Request(origin+'/ingest/'+app,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',...additional},body:JSON.stringify(body)});
  const body={ticket,accounts:[{...account,username:'live@example.test'}]};
  for(const [app,key,extra,status] of [['school','wrong',{},403],['school',env.SYNC_SCHOOL_KEY,{Origin:origin},403],['po',env.SYNC_PO_KEY,{},409]]){
   r=await worker.fetch(ingress(app,key,body,extra),e);assert.equal(r.status,status);
  }
  r=await worker.fetch(ingress('school',env.SYNC_SCHOOL_KEY,body),e);assert.equal(r.status,200);
  r=await worker.fetch(ingress('school',env.SYNC_SCHOOL_KEY,body),e);assert.equal(r.status,409);
  const imported=await (await worker.fetch(admin('/api/registry?app=school&source=imported'),e)).json();
  const live=await (await worker.fetch(admin('/api/registry?app=school&source=live'),e)).json();
  assert.equal(imported.rows[0].username,account.username);assert.equal(live.rows[0].username,'live@example.test');
  r=await worker.fetch(post('/api/users/reset-password',{}),e);assert.equal(r.status,404);
  r=await worker.fetch(admin('/api/export.xlsx?source=live'),e);assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store, private');
  const serialized=JSON.stringify(db.d.prepare('SELECT * FROM sync_tickets').all());assert.ok(!serialized.includes(ticket));
  r=await worker.fetch(admin('/api/dashboard'),e);assert.equal(r.status,200);assert.ok((await r.json()).apps.every(a=>a.mutations.every(m=>!m.enabled)));
  assert.ok(db.d.prepare('SELECT COUNT(*) n FROM access_sessions').get().n>=1);
 }finally{globalThis.fetch=old;db.d.close()}
});
test('XLSX user content cannot become formulas',()=>{const output=Buffer.from(excel([['=1+2','<script>']]));assert.equal(output.readUInt32LE(0),0x04034b50);assert.ok(output.includes(Buffer.from('t="inlineStr"')));assert.ok(output.includes(Buffer.from('&lt;script&gt;')));assert.ok(!output.includes(Buffer.from('<f>')))});
