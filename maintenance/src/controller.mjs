import {initialState, decision, snapshot, hasApp, json, maintenanceResponse, validateChange, updateState} from "./policy.mjs";

async function authorized(request, key) {
  if (typeof key !== "string" || key.length < 32 || key.length > 512) return false;
  const header = request.headers.get("Authorization") || "";
  const encoder = new TextEncoder();
  const [a,b] = await Promise.all([header,"Bearer "+key].map(value=>crypto.subtle.digest("SHA-256",encoder.encode(value))));
  const aa=new Uint8Array(a),bb=new Uint8Array(b);
  let diff=0;
  for (let i=0;i<aa.length;i++) diff |= aa[i]^bb[i];
  return diff===0;
}
export async function handleController(request, storage, key, artwork, now = Date.now()) {
  const url = new URL(request.url);
  if (url.pathname === "/v1/gate" && request.method === "GET") {
    const app=url.searchParams.get("app"),kind=url.searchParams.get("kind");
    if(!hasApp(app)||!["document","api"].includes(kind)) return json({error:"Invalid application or request type"},400);
    const state=await storage.get("state") || initialState();
    const result=decision(state,app,now);
    return result.active ? maintenanceResponse(result,kind,artwork) : new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
  }
  if (url.pathname !== "/v1/control") return json({error:"Not found"},404);
  if (!await authorized(request,key)) return json({error:"Unauthorized"},401);
  if (request.method==="GET") return json(snapshot(await storage.get("state") || initialState(),now));
  if (request.method!=="POST") return json({error:"Method not allowed"},405,{"Allow":"GET, POST"});
  let change;
  try {
    const body=await request.text();
    if(body.length>4096) return json({error:"Payload too large"},413);
    change=validateChange(JSON.parse(body),now);
  } catch (error) {return json({error:"Invalid maintenance command"},400);}
  const next=await storage.transaction(async tx => {
    const state=await tx.get("state") || initialState();
    const updated=updateState(state,change,now);
    if(updated) await tx.put("state",updated);
    return updated;
  });
  return next ? json(snapshot(next,now)) : json({error:"Maintenance state changed. Refresh and try again."},409);
}
