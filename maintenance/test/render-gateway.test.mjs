import test from "node:test";
import assert from "node:assert/strict";
import {createServer,request} from "node:http";
import {ROUTES, resolveRoute, proxyHeaders} from "../routes.mjs";
import {createGateway} from "../render-gateway.mjs";
import {initialState,updateState,validateChange} from "../src/policy.mjs";
import {createStorage} from "../storage.mjs";
const at=Date.parse("2026-12-29T05:00:00Z");
const key="local-test-key-abcdefghijklmnopqrstuvwxyz";

test("the 19 Render rewrite rules preserve the exact destination paths",()=>{
 assert.equal(ROUTES.length,19);
 const cases=[
 ["/po","https://hasani-po-tracker.pages.dev/"],
 ["/_next/static/a.js?x=1","https://hasani-po-tracker.pages.dev/_next/static/a.js?x=1"],
 ["/hasani-books-logo-horizontal.png","https://hasani-po-tracker.pages.dev/hasani-books-logo-horizontal.png"],
 ["/teal-pearl-scene.png","https://hasani-po-tracker.pages.dev/teal-pearl-scene.png"],
 ["/hasani-books-logo-stacked.png","https://hasani-po-tracker.pages.dev/hasani-books-logo-stacked.png"],
 ["/school","https://hasani-school-purchase.pages.dev/"],
 ["/school/api/bootstrap","https://hasani-school-purchase.pages.dev/api/bootstrap"],
 ["/assets","https://hbasets.pages.dev/"],
 ["/assets/api/a","https://hbasets.pages.dev/api/a"],
 ["/quotation","https://hbquo.pages.dev/"],
 ["/quotation/api/a","https://hbquo.pages.dev/api/a"],
 ["/order","https://hasani-orders.pages.dev/order/"],
 ["/order/api/a","https://hasani-orders.pages.dev/order/api/a"],
 ["/fleet","https://hbfleet.pages.dev/"],
 ["/fleet/api/a","https://hbfleet.pages.dev/api/a"],
 ["/payroll","https://hasanihub.onrender.com/payroll/"],
 ["/payroll/api/a","https://hasanihub.onrender.com/payroll/api/a"],
 ["/uniform","https://hbuni.pages.dev/uniform/"],
 ["/uniform/api/a","https://hbuni.pages.dev/uniform/api/a"],
 ];
 for(const [source,target] of cases)assert.equal(resolveRoute(source).url.href,target,source);
 for(const bad of ["/","/admin.html","/school-other","//evil.test/school","/school/%2e%2e/payroll","/school/%2Fsecret","/school/../admin","/po/unknown","/order\\hello"])assert.equal(resolveRoute(bad),null,bad);
});
test("proxy headers preserve credentials, multiple cookies and CORS while removing hop headers and untrusted forwarding",()=>{
 const a=proxyHeaders({host:"evil",connection:"x-private", "x-private":"secret",authorization:"Bearer example",cookie:"session=example",origin:"https://www.hasanione.com","x-forwarded-for":"spoof","if-none-match":"old"},{host:"hasanihub.onrender.com"});
 assert.equal(a.authorization,"Bearer example");assert.equal(a.cookie,"session=example");assert.equal(a.origin,"https://www.hasanione.com");assert.equal(a.host,"hasanihub.onrender.com");assert.equal(a["x-forwarded-for"],undefined);assert.equal(a["x-private"],undefined);assert.equal(a["if-none-match"],undefined);
 const b=proxyHeaders({"set-cookie":["a=1","b=2"],"access-control-allow-origin":"https://www.hasanione.com","cache-control":"public","transfer-encoding":"chunked"},{response:true});
 assert.deepEqual(b["set-cookie"],["a=1","b=2"]);assert.equal(b["access-control-allow-origin"],"https://www.hasanione.com");assert.match(b["cache-control"],/no-store/);assert.equal(b["transfer-encoding"],undefined);
});
test("Render HTTP gateway intercepts documents and writes while keeping admin and normal routing available",async t=>{
 let state=initialState(),forwarded=0,failed=false;
 const storage={get:async()=>{if(failed)throw Error("database unavailable");return state},transaction:async fn=>fn({get:async()=>state,put:async(_,next)=>{state=next}})};
 const proxy=(req,res,url)=>{forwarded++;res.writeHead(200,{"Content-Type":"text/plain"});res.end(url.href)};
 const server=createServer(createGateway({storage,key,artwork:"data:image/webp;base64,AAAA",proxy,now:()=>at}));
 await new Promise((resolve,reject)=>{server.on("error",reject);server.listen(0,"127.0.0.1",resolve)});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base="http://127.0.0.1:"+server.address().port;
 const get=(path,options)=>fetch(base+path,options);
 assert.equal((await get("/school")).status,200);
 assert.equal(await (await get("/payroll/api/data")).text(),"https://hasanihub.onrender.com/payroll/api/data");
 assert.equal((await get("/v1/control")).status,401);
 const update=body=>get("/v1/control",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body)});
 assert.equal((await update({scope:"all",enabled:true,revision:0})).status,200);
 const doc=await get("/school",{headers:{Accept:"text/html"}});
 assert.equal(doc.status,503);assert.match(await doc.text(),/data:image\/webp;base64,AAAA/);
 const api=await get("/school/api/purchases",{method:"POST",body:"new record",headers:{"Content-Type":"application/json",Accept:"text/html"}});
 assert.equal(api.status,503);assert.equal((await api.json()).code,"MAINTENANCE");assert.equal(forwarded,2);
 const apiNavigation=await get("/school/api/purchases",{headers:{Accept:"text/html"}});assert.equal((await apiNavigation.json()).code,"MAINTENANCE");
 assert.equal((await get("/health")).status,200);
 assert.equal((await get("/admin.html")).status,404);
 assert.equal((await update({scope:"all",enabled:false,revision:1})).status,200);
 assert.equal((await get("/school")).status,200);assert.equal(forwarded,3);
 failed=true;const unavailable=await get("/school",{headers:{Accept:"text/html"}});assert.equal(unavailable.status,503);assert.match(await unavailable.text(),/availability is being checked/);
 assert.equal(forwarded,3);
});
test("Postgres storage locks the state in a transaction; never creates app tables",async()=>{
 const calls=[];const client={query:async(sql,params)=>{calls.push([sql,params]);if(sql.startsWith("SELECT"))return {rows:[{state:initialState()}]};return {rows:[]}},release:()=>calls.push(["release"])};
 const s=createStorage({connect:async()=>client,query:client.query});
 await s.transaction(async tx=>{const state=await tx.get("state");await tx.put("state",updateState(state,validateChange({scope:"all",enabled:true,revision:0},at),at))});
 assert.equal(calls[0][0],"BEGIN");assert.match(calls[1][0],/FOR UPDATE/);assert.match(calls[2][0],/UPDATE hasani_maintenance_state/);assert.equal(calls[3][0],"COMMIT");assert.equal(calls[4][0],"release");
});
