import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createFleetPresenceHandler,FLEET_APP_ID,ACTIVE_RPC} from "./fleet-presence.js";
import {onlinePresenceSummary} from "./order-presence.js";
const id="00000000-0000-4000-8000-000000000017";
const token="Bearer test_token_abcdefghijk12345";
const identity={id,email:"fleet.staff@hbfleet.internal",role:"authenticated",is_anonymous:false};
async function run({origin="https://www.hasanione.com",authorization=token,user=identity,key="sb_publishable_test",identityStatus=200,rpcStatus=200,range="0-0/1",networkFailure=false}={}){
 const calls=[],writes=[];
 let status,body;
 const res={status(n){status=n;return this},json(b){body=b;return this},sendStatus(n){status=n;return this}};
 const fetcher=async(url,opts)=>{
  calls.push({url,opts});
  if(networkFailure)throw Error("private error");
  if(url.endsWith("/auth/v1/user"))return new Response(JSON.stringify(user),{status:identityStatus});
  return {ok:rpcStatus>=200&&rpcStatus<300,status:rpcStatus,headers:new Headers(range===null?{}:{"content-range":range}),json(){throw Error("must not read data")},text(){throw Error("must not read data")}};
 };
 await createFleetPresenceHandler({pool:{},fetcher,publishableKey:key,record:async(...args)=>writes.push(args)})({headers:{origin,authorization,"user-agent":"Windows"},body:{user_id:"forged",branch:"forged",display_name:"forged"}},res);
 return {status,body,calls,writes};
}
test("verified session and forced-evaluation body-free RPC record only approved metadata",async()=>{
 const r=await run();assert.equal(r.status,204);assert.equal(r.calls.length,2);
 assert.equal(r.calls[0].url,"https://krmqpwwwnunqisyfurwf.supabase.co/auth/v1/user");
 assert.equal(r.calls[1].url,"https://krmqpwwwnunqisyfurwf.supabase.co"+ACTIVE_RPC);
 assert.match(ACTIVE_RPC,/pgrst_scalar=not\.is\.null$/);
 assert.equal(r.calls[1].opts.method,"HEAD");
 assert.equal(r.calls[1].opts.headers.Prefer,"count=exact");
 for(const c of r.calls){assert.equal(c.opts.headers.Authorization,token);assert.equal(c.opts.redirect,"error");assert.equal(c.opts.cache,"no-store");assert.equal(c.opts.body,undefined)}
 assert.deepEqual(r.writes[0].slice(1),[FLEET_APP_ID,createHash("sha256").update(FLEET_APP_ID+":"+id).digest("hex"),{account:"fleet.staff",device:"Windows"}]);
});
test("origin, token and key validated before upstream calls",async()=>{
 for(const [options,status] of [[{origin:"https://evil.test"},403],[{authorization:""},401],[{key:"sb_secret_x"},503],[{key:""},503]]){
  const r=await run(options);assert.equal(r.status,status);assert.equal(r.calls.length,0);assert.equal(r.writes.length,0);
 }
});
test("reject unverified identities, inactive or orphan profiles",async()=>{
 for(const [options,status] of [[{identityStatus:401},401],[{user:{...identity,id:"bad"}},401],[{user:{...identity,is_anonymous:true}},401],[{user:{...identity,role:"service_role"}},401],[{user:{...identity,email:"user@another.test"}},401],[{rpcStatus:403},403],[{rpcStatus:401},403]]){
  const r=await run(options);assert.equal(r.status,status);assert.equal(r.writes.length,0);
 }
});
test("unproven HEAD results and upstream failures fail closed without private diagnostics",async()=>{
 for(const options of [{range:null},{range:"0-0/*"},{range:"*/0"},{range:"0-0/2"},{rpcStatus:204},{rpcStatus:404},{identityStatus:503},{networkFailure:true}]){
  const r=await run(options);assert.equal(r.status,503);assert.equal(r.writes.length,0);assert.doesNotMatch(JSON.stringify(r.body),/private error|test_token/);
 }
});
test("Fleet totals use verified observations without a publisher key",()=>{
 const row={app_id:FLEET_APP_ID,active_users:1,last_active_at:"2026-12-17T00:00:00Z"};
 assert.equal(onlinePresenceSummary(row,{}).active_users,1);
 assert.equal(onlinePresenceSummary({...row,active_users:0},{}).active_users,0);
 assert.equal(onlinePresenceSummary({...row,last_active_at:null},{}).active_users,null);
});
