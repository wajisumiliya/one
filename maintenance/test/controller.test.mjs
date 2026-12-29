import test from "node:test";
import assert from "node:assert/strict";
import {handleController} from "../src/controller.mjs";
import {APPS, decision, initialState, validateChange, updateState, requestKind, maintenanceResponse} from "../src/policy.mjs";
import {checkMaintenance} from "../src/gateway.mjs";
const now=Date.parse("2026-12-29T05:00:00Z");
const key="a".repeat(40);
const base="https://maintenance.test";
function store(){
 const data=new Map();
 return {get:async k=>data.get(k),put:async(k,v)=>data.set(k,v),transaction:async fn=>fn({get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)})};
}
function call(storage,path,body,auth=true){
 return handleController(new Request(base+path,{method:body===undefined?"GET":"POST",headers:auth?{Authorization:"Bearer "+key}:{},body:body===undefined?undefined:JSON.stringify(body)}),storage,key,"",now);
}
test("fresh controller is off for all eight applications",async()=>{
 const s=store();
 for(const app of Object.keys(APPS)) assert.equal((await call(s,"/v1/gate?app="+app+"&kind=document",undefined,false)).status,204);
 assert.equal((await call(s,"/v1/control",undefined,false)).status,401);
 assert.equal((await call(s,"/v1/control",{scope:"all",enabled:true,revision:0},false)).status,401);
 assert.equal((await call(s,"/v1/gate?app=__proto__&kind=api")).status,400);
});
test("global switch, stale update, HTML vs API, and restore all",async()=>{
 const s=store();
 assert.equal((await call(s,"/v1/control",{scope:"school",enabled:true,revision:0})).status,200);
 const active=await call(s,"/v1/control",{scope:"all",enabled:true,revision:1,message:"Upgrade <script>alert(1)</script>"});
 assert.equal(active.status,200);
 assert.equal(Object.values((await active.json()).effective).filter(Boolean).length,8);
 assert.equal((await call(s,"/v1/control",{scope:"all",enabled:false,revision:1})).status,409);
 const doc=await call(s,"/v1/gate?app=payroll&kind=document",undefined,false);
 assert.equal(doc.status,503);assert.match(doc.headers.get("Content-Type"),/text\/html/);assert.match(doc.headers.get("Cache-Control"),/no-store/);
 const html=await doc.text();assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
 const api=await call(s,"/v1/gate?app=po&kind=api");
 assert.equal(api.status,503);assert.equal((await api.json()).code,"MAINTENANCE");assert.equal(api.headers.get("Retry-After"),"60");
 const restore=await call(s,"/v1/control",{scope:"all",enabled:false,revision:2});
 assert.equal(restore.status,200);const state=await restore.json();assert.equal(Object.values(state.effective).some(Boolean),false);assert.equal(state.audit.length,3);assert.deepEqual(state.apps,{});
});
test("scheduled scope activates and expires in UTC and preserves other apps",()=>{
 const change=validateChange({scope:"school",enabled:true,revision:0,startAt:"2026-12-29T06:00:00Z",endAt:"2026-12-29T07:00:00Z"},now);
 const s=updateState(initialState(),change,now);
 assert.equal(decision(s,"school",now).active,false);
 assert.equal(decision(s,"school",Date.parse("2026-12-29T06:00:00Z")).active,true);
 assert.equal(decision(s,"payroll",Date.parse("2026-12-29T06:00:00Z")).active,false);
 assert.equal(decision(s,"school",Date.parse("2026-12-29T07:00:00Z")).active,false);
 assert.throws(()=>validateChange({scope:"all",enabled:true,revision:0,endAt:"2026-12-28T00:00:00Z"},now));
 assert.throws(()=>validateChange({scope:"all",enabled:"true",revision:0},now));
 assert.throws(()=>validateChange({scope:"all",enabled:true,revision:0,extra:1},now));
});
test("gateway fails closed, returns null only for authoritative 204, HEAD has no body",async()=>{
 const req=new Request("https://www.hasanione.com/payroll",{headers:{Accept:"text/html"}});
 assert.equal(requestKind(req),"document");
 assert.equal(requestKind(new Request(req.url,{method:"POST",headers:{Accept:"text/html"}})),"api");
 assert.equal(await checkMaintenance(req,{MAINTENANCE_GATE:{fetch:async()=>new Response(null,{status:204})}},"payroll"),null);
 assert.equal((await checkMaintenance(req,{},"payroll")).status,503);
 const r=await checkMaintenance(new Request(req.url,{method:"HEAD",headers:{Accept:"text/html"}}),{MAINTENANCE_GATE:{fetch:async()=>maintenanceResponse({},"document")}},"payroll");
 assert.equal(r.status,503);assert.equal(await r.text(),"");
});
