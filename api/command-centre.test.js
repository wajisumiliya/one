import test from "node:test";
import assert from "node:assert/strict";
import {TARGETS,probe,healthStatus,makeAlerts,validateBranchSnapshot,sampleUsage,commandAnalytics,saveBranchSnapshot,getBranchSnapshots,recordIncidentTransition,BRANCH_APP_IDS,branchReportState} from "./command-centre.js";
const id=Object.keys(TARGETS)[0],target=TARGETS[id];
test("successful or protected routes are reachable, and redirects stay on same host",async()=>{
 let n=0;
 let r=await probe(target,async()=>++n===1?{code:302,location:"/po/"}:{code:200,certExpires:"2027-01-01T00:00:00Z"});
 assert.equal(r.state,"reachable");assert.equal(n,2);
 r=await probe(target,async()=>({code:403}));assert.equal(r.state,"protected");
 n=0;r=await probe(target,async()=>{n++;return {code:302,location:"https://other.example/"}});assert.equal(r.state,"redirect");assert.equal(n,1);
 r=await probe(target,async()=>({code:302,location:"/"}));assert.equal(r.state,"redirect");
});
test("canonical www redirects do not cause false service alerts",async()=>{
 const visited=[];
 const r=await probe("https://hasanione.com/po",async url=>{
  visited.push(url.href);
  return visited.length===1?{code:301,location:"https://www.hasanione.com/po"}:{code:200};
 });
 assert.equal(r.state,"reachable");
 assert.deepEqual(visited,["https://hasanione.com/po","https://www.hasanione.com/po"]);
 assert.ok(Object.values(TARGETS).every(url=>new URL(url).origin==="https://www.hasanione.com"));
 for(const location of ["https://www.hasanione.com/","https://hasanione.com/index.html","https://www.hasanione.com.evil.example/po","http://www.hasanione.com/po","https://user@www.hasanione.com/po","https://www.hasanione.com:444/po"]){
  let calls=0;
  const result=await probe(target,async()=>{calls++;return {code:301,location}});
  assert.equal(result.state,"redirect");
  assert.equal(calls,1);
 }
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
 const queries=[];const db={query:async(sql,args)=>{queries.push({sql,args});return {rows:[{accepted:true}],rowCount:1}}};
 await sampleUsage(db);const a=await commandAnalytics(db,999);
 assert.equal(a.days,7);assert.equal(queries.length,5);
 assert.ok(!queries.some(q=>/account_label|display_name|session_id/.test(q.sql)));
 await saveBranchSnapshot(db,validateBranchSnapshot({app_id:id,branches:[{branch:"HQ",active_accounts:1}]}));
 assert.equal(JSON.parse(queries.at(-1).args[1])[0].active_accounts,null);
 await getBranchSnapshots(db);assert.match(queries.at(-1).sql,/90 seconds/);
});

test("branch support is based on verified account models; stale and future reports are rejected",()=>{
 const now=Date.now();
 assert.equal(BRANCH_APP_IDS.size,7);
 assert.equal(validateBranchSnapshot({app_id:Object.keys(TARGETS)[2],branches:[]}),null);
 assert.equal(validateBranchSnapshot({app_id:id,sampled_at:new Date(now-91000).toISOString(),branches:[]},now),null);
 assert.equal(validateBranchSnapshot({app_id:id,sampled_at:new Date(now+11000).toISOString(),branches:[]},now),null);
 assert.equal(validateBranchSnapshot({app_id:id,sampled_at:new Date(now-1000).toISOString(),branches:[]},now).sampled_at,new Date(now-1000).toISOString());
});
test("outage and recovery operations are bounded to confirmed failures and successful probes",async()=>{
 const calls=[],db={query:async(sql,args)=>{calls.push({sql,args});return {rows:[]}}};
 await recordIncidentTransition(db,id,new Date(),"unavailable");
 assert.match(calls[0].sql,/count\(\*\)=2 AND bool_and/);
 await recordIncidentTransition(db,id,new Date(),"redirect");
 assert.equal(calls.length,1);
 await recordIncidentTransition(db,id,new Date(),"reachable");
 assert.match(calls[1].sql,/UPDATE command_incidents SET recovered_at/);
});

test("branch dashboard distinguishes unavailable, unconfigured, stale, awaiting and fresh without inventing zeros",()=>{
 const ids=Object.keys(TARGETS),keys=Object.fromEntries(ids.map(id=>[id,"x".repeat(32)]));
 const row=(i,branches=null,reported_at=null)=>({app_id:ids[i],title:"App",branches,reported_at});
 const t=new Date().toISOString(),counts=[{branch:"HQ",active_accounts:0}];
 assert.equal(branchReportState(row(0),keys).branch_status,"awaiting");
 assert.equal(branchReportState(row(1,null,t),keys).branch_status,"stale");
 assert.equal(branchReportState(row(7,counts,t),{}).branch_status,"not_configured");
 assert.equal(branchReportState(row(7,counts,t),{}).branches,null);
 for(const i of [2,3,4,5,6])assert.equal(branchReportState(row(i),keys).branch_status,"unavailable");
 assert.equal(branchReportState(row(2,counts,t),keys).branches,null);
 assert.equal(branchReportState(row(2,counts,t),keys).branch_status,"unavailable");
 for(const i of [0,1,3,4,5,6,7]){
  assert.equal(branchReportState(row(i,counts,t),keys).branch_status,"fresh");
  assert.deepEqual(branchReportState(row(i,counts,t),keys).branches,counts);
  assert.equal(branchReportState(row(i,null,t),keys).branch_status,"stale");
  assert.equal(branchReportState(row(i,null,t),keys).branches,null);
 }
 assert.equal(branchReportState(row(0,[],t),keys).branch_status,"fresh");
});
