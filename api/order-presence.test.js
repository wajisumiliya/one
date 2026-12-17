import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createOrderPresenceHandler,onlinePresenceSummary,ORDER_APP_ID} from "./order-presence.js";
const id="00000000-0000-4000-8000-000000000011";
const token="Bearer test_token_abcdefghijk12345";
async function run({origin="https://www.hasanione.com",authorization=token,user={id,email:"staff@hb-order.internal"},rows=[{id,disabled:false,full_name:"Test staff"}],identityStatus=200,profileStatus=200,networkFailure=false}={}){
 const calls=[],writes=[];
 let status,body;
 const res={status(n){status=n;return this},json(b){body=b;return this},sendStatus(n){status=n;return this}};
 const fetcher=async (url,opts)=>{
  calls.push({url,opts});
  if(networkFailure)throw Error("private details");
  const identity=url.endsWith("/auth/v1/user");
  return new Response(JSON.stringify(identity?user:rows),{status:identity?identityStatus:profileStatus});
 };
 const handler=createOrderPresenceHandler({pool:{},fetcher,record:async(...args)=>writes.push(args)});
 await handler({headers:{origin,authorization,"user-agent":"Windows"},body:{id:"forged",branch:"forged",account_label:"forged"}},res);
 return {status,body,calls,writes};
}
test("Order verifies identity and own profile before recording only approved fields",async()=>{
 const r=await run();assert.equal(r.status,204);assert.equal(r.calls.length,2);
 assert.match(r.calls[1].url,new RegExp("id=eq."+id+"$"));
 assert.equal(r.calls[0].opts.redirect,"error");assert.equal(r.calls[1].opts.redirect,"error");
 assert.equal(r.calls[0].opts.headers.Authorization,token);
 assert.deepEqual(r.writes[0].slice(1),[ORDER_APP_ID,createHash("sha256").update(ORDER_APP_ID+":"+id).digest("hex"),{account:"staff",name:"Test staff",device:"Windows"}]);
});
test("reject missing auth and non-portal origins without upstream requests",async()=>{
 for(const options of [{origin:"https://other.example"},{authorization:""}]){
  const r=await run(options);assert.equal(r.calls.length,0);assert.equal(r.writes.length,0);assert.ok([401,403].includes(r.status));
 }
});
test("reject invalid, anonymous, disabled or mismatched profiles",async()=>{
 for(const options of [{identityStatus:401},{user:{id:"not-uuid"}},{user:{id,is_anonymous:true}},{rows:[{id,disabled:true}]},{rows:[{id:"wrong",disabled:false}]},{rows:[]},{profileStatus:403}]){
  const r=await run(options);assert.ok([401,403].includes(r.status));assert.equal(r.writes.length,0);
 }
});
test("upstream failures return safe diagnostics, not private error text",async()=>{
 for(const options of [{networkFailure:true},{identityStatus:503},{profileStatus:503}]){
  const r=await run(options);assert.equal(r.status,503);assert.equal(r.writes.length,0);assert.doesNotMatch(JSON.stringify(r.body),/private details|test_token/);
 }
});
test("public Order totals don't require a publisher secret; other apps unchanged",()=>{
 const row={app_id:ORDER_APP_ID,active_users:2,last_active_at:"2026-12-17T00:00:00Z"};
 assert.equal(onlinePresenceSummary(row,{}).active_users,2);
 assert.equal(onlinePresenceSummary({...row,active_users:0},{}).active_users,0);
 assert.equal(onlinePresenceSummary({...row,last_active_at:null},{}).active_users,null);
 const other={...row,app_id:"other"};
 assert.equal(onlinePresenceSummary(other,{}).active_users,null);
 assert.equal(onlinePresenceSummary(other,{other:"a".repeat(32)}).active_users,2);
});
