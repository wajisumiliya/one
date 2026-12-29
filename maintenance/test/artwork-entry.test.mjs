import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createGateway} from "../render-gateway.mjs";
test("rewritten app entries retain artwork without navigation headers", async () => {
 const state={global:{startAt:null,endAt:null,message:"Maintenance"},apps:{}};
 const server=createServer(createGateway({storage:{get:async()=>state},key:"test",artwork:"data:image/webp;base64,AAAA",proxy:()=>{throw Error("Unexpected proxy")}}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try {
 const base="http://127.0.0.1:"+server.address().port;
 for(const app of ["school","po","order","uniform","quotation","fleet","assets","payroll"]){
 const res=await fetch(base+"/"+app);
 assert.equal(res.status,503);
 assert.match(res.headers.get("content-type"),/text\/html/);
 assert.match(await res.text(),/data:image\/webp;base64,AAAA/);
 const api=await fetch(base+"/"+app,{headers:{accept:"application/json"}});
 assert.match(api.headers.get("content-type"),/application\/json/);
 }
 const api=await fetch(base+"/payroll/api/test",{headers:{accept:"text/html"}});
 assert.match(api.headers.get("content-type"),/application\/json/);
 } finally {await new Promise(resolve=>server.close(resolve));}
});
