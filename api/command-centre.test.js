import test from "node:test";
import assert from "node:assert/strict";
import {TARGETS,probe,healthStatus,makeAlerts,validateBranchSnapshot,sampleUsage,commandAnalytics,saveBranchSnapshot,getBranchSnapshots} from "./command-centre.js";
const id=Object.keys(TARGETS)[0],target=TARGETS[id];
test("successful or protected routes are reachable, and redirects stay on same host",async()=>{
 let n=0;
 let r=await probe(target,async()=>++n===1?{code:302,location:"/po/"}:{code:200,certExpires:"2027-01-01T00:00:00Z"});
 assert.equal(r.state,"reachable");assert.equal(n,2);
 r=await probe(target,async()=>({code:403}));assert.equal(r.state,"protected");
 n=0;r=await probe(target,async()=>{n++;return {code:302,location:"https://other.example/"}});assert.equal(r.state,"redirect");assert.equal(n,1);
 r=await probe(target,async()=>({code:302,location:"/"}));assert.equal(r.state,"redirect");
});
test("network errors and 500s are unavailable; only consecutive failures become down",async()=>{
 assert.equal((await probe(target,async()=>{throw Error("timeout")})).state,"unavailable");
 assert.equal((await probe(target,async()=>({code:500}))).state,"unavailable");
 const row={app_id:id,title:"PO",checked_at:new Date().toISOString(),state:"unavailable",consecutive_failed:1};
 assert.equal(healthStatus(row),"checking");assert.equal(healthStatus({...row,consecutive_failed:2}),"down");
 assert.equal(healthStatus({...row,checked_at:"2000-01-01"}),"unknown");
 assert.equal(healthStatus({...row,state:"reachable",response_ms:2000}),"slow");
 assert.equal(makeAlerts([{...row,consecutive_failed:2}])[0].level,"critical");
});
test("branch snapshots must be aggregates and suppress small nonzero counts",()=>{
 assert.deepEqual(validateBranchSnapshot({app_id:id,branches:[{branch:"HQ",active_accounts:2},{branch:"SP",active_accounts:4}]}),{app_id:id,branches:[{branch:"HQ",active_accounts:null},{branch:"SP",active_accounts:4}]});
 for(const body of [
  {app_id:id,user_id:"user",branches:[]},
  {app_id:id,branches:[{branch:"HQ",active_accounts:1,account_label:"name"}]},
  {app_id:id,branches:[{branch:"HQ",active_accounts:-1}]},
  {app_id:id,branches:[{branch:"HQ",active_accounts:2},{branch:"hq",active_accounts:3}]},
  {app_id:"unknown",branches:[]}
 ])assert.equal(validateBranchSnapshot(body),null);
});
test("analytics selects only aggregate counts and bounded periods",async()=>{
 const queries=[];const db={query:async(sql,args)=>{queries.push({sql,args});return {rows:[],rowCount:1}}};
 await sampleUsage(db);const a=await commandAnalytics(db,999);
 assert.equal(a.days,7);assert.equal(queries.length,5);
 assert.ok(!queries.some(q=>/account_label|display_name|session_id/.test(q.sql)));
 await saveBranchSnapshot(db,validateBranchSnapshot({app_id:id,branches:[{branch:"HQ",active_accounts:1}]}));
 assert.equal(JSON.parse(queries.at(-1).args[1])[0].active_accounts,null);
 await getBranchSnapshots(db);assert.match(queries.at(-1).sql,/90 seconds/);
});
