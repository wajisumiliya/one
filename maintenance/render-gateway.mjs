import {request as httpsRequest} from "node:https";
import {Readable} from "node:stream";
import {decision, requestKind, maintenanceResponse, json} from "./src/policy.mjs";
import {handleController} from "./src/controller.mjs";
import {resolveRoute, proxyHeaders} from "./routes.mjs";

function send(res,response,head=false){
 res.writeHead(response.status,Object.fromEntries(response.headers));
 if(head||!response.body)return res.end();
 const stream=Readable.fromWeb(response.body);
 stream.on("error",()=>res.destroy());stream.pipe(res);
}
async function readBody(req,limit=4096){
 let bytes=0;const chunks=[];
 for await(const chunk of req){bytes+=chunk.length;if(bytes>limit)throw Error("Request too large");chunks.push(chunk)}
 return Buffer.concat(chunks);
}
export function forward(req,res,target,{requestImpl=httpsRequest}={}){
 const upstream=requestImpl(target,{method:req.method,headers:proxyHeaders(req.headers,{host:target.host}),timeout:60000},origin=>{
  res.writeHead(origin.statusCode||502,proxyHeaders(origin.headers,{response:true}));
  origin.on("error",()=>res.destroy());
  origin.pipe(res);
 });
 upstream.on("error",()=>{if(!res.headersSent)send(res,json({error:"Application upstream unavailable"},502));else res.destroy()});
 upstream.on("timeout",()=>upstream.destroy(Error("Upstream timeout")));
 req.on("aborted",()=>upstream.destroy());
 res.on("close",()=>{if(!res.writableEnded)upstream.destroy()});
 req.pipe(upstream);
}
export function createGateway({storage,key,artwork,proxy=forward,now=()=>Date.now()}){
 return async function gateway(req,res){
  let path;try{path=new URL(req.url,"https://gateway.invalid").pathname}catch{return send(res,json({error:"Invalid request"},400))}
  const head=req.method==="HEAD";
  try{
   if(path==="/health"){
    await storage.get("state");
    return send(res,json({ok:true}),head);
   }
   if(path==="/v1/control"||path==="/v1/gate"){
    if(!["GET","POST","HEAD"].includes(req.method))return send(res,json({error:"Method not allowed"},405),head);
    const body=req.method==="POST"?await readBody(req):undefined;
    const internal=new Request("https://gateway.invalid"+req.url,{method:req.method,headers:req.headers,body});
    return send(res,await handleController(internal,storage,key,artwork,now()),head);
   }
   const route=resolveRoute(req.url);
   if(!route)return send(res,json({error:"Not found"},404),head);
   if(!["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS"].includes(req.method))return send(res,json({error:"Method not allowed"},405),head);
   const input=new Request("https://gateway.invalid"+req.url,{method:req.method,headers:req.headers});
   // API requests and all non-document resources receive JSON, never a maintenance HTML form.
   const apiPath=route.url.pathname.split("/").includes("api") || route.url.pathname.startsWith("/_next/");
   // Entry URLs are document endpoints unless the caller explicitly requests JSON
   // or identifies a non-document resource. Rewrites and launchers can supply
   // empty fetch destinations or CORS mode even for application entry requests.
   const entry=path===("/"+route.app)||path===("/"+route.app+"/");
   const accept=input.headers.get("accept")||"";
   const dest=input.headers.get("sec-fetch-dest")||"";
   const explicitJson= /(?:application\/json|application\/[^,;\s]+\+json)/i.test(accept) && !accept.includes("text/html");
   const entryDocument=entry && ["GET","HEAD"].includes(req.method) &&
     !explicitJson && ["","empty","document"].includes(dest);
   const kind=apiPath ? "api" : entryDocument ? "document" : requestKind(input);
   try{
    const state=await storage.get("state");
    const status=decision(state,route.app,now());
    if(status.active)return send(res,maintenanceResponse(status,kind,artwork),head);
   }catch{
    return send(res,maintenanceResponse({message:"Application availability is being checked. Please try again shortly."},kind,artwork),head);
   }
   return proxy(req,res,route.url);
  }catch{
   if(!res.headersSent)return send(res,json({error:"Gateway unavailable"},503),head);
   res.destroy();
  }
 };
}
