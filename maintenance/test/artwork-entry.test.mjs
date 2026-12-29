import test from "node:test";
import assert from "node:assert/strict";
import {createServer, get} from "node:http";
const rawGet=url=>new Promise((resolve,reject)=>{get(url,res=>{let body="";res.setEncoding("utf8");res.on("data",chunk=>body+=chunk);res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body}));}).on("error",reject);});
import {createGateway} from "../render-gateway.mjs";
test("rewritten app entries retain artwork without navigation headers", async () => {
 const state={global:{startAt:null,endAt:null,message:"Maintenance"},apps:{}};
 const server=createServer(createGateway({storage:{get:async()=>state},key:"test",artwork:"data:image/webp;base64,AAAA",proxy:()=>{throw Error("Unexpected proxy")}}));
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 try {
 const base="http://127.0.0.1:"+server.address().port;
 for(const app of ["school","po","order","uniform","quotation","fleet","assets","payroll"]){
 const res=await rawGet(base+"/"+app);
 assert.equal(res.status,503);
 assert.match(res.headers["content-type"],/text\/html/);
 assert.match(res.body,/data:image\/webp;base64,AAAA/);
 const click=await fetch(base+"/"+app,{headers:{"sec-fetch-dest":"empty",accept:"*/*"}});
 assert.match(click.headers.get("content-type"),/text\/html/,app);
 assert.match(await click.text(),/data:image\/webp;base64,AAAA/);
 const api=await fetch(base+"/"+app,{headers:{accept:"application/json"}});
 assert.match(api.headers.get("content-type"),/application\/json/);
 }
 const api=await fetch(base+"/payroll/api/test",{headers:{accept:"text/html"}});
 assert.match(api.headers.get("content-type"),/application\/json/);
 } finally {await new Promise(resolve=>server.close(resolve));}
});
