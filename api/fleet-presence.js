import {createHash} from "node:crypto";
import {recordPresence,browserDevice} from "./presence-monitor.js";

export const FLEET_APP_ID="00000000-0000-4000-8000-000000000007";
const BASE="https://krmqpwwwnunqisyfurwf.supabase.co";
const ORIGINS=new Set(["https://hasanione.com","https://www.hasanione.com"]);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT=/^([a-z0-9][a-z0-9._-]{2,31})@hbfleet\.internal$/;

// The existing stable, read-only catalog RPC calls current_profile(), which
// rejects missing/inactive profiles. HEAD keeps the catalog out of Render.
// Crucial: an unfiltered HEAD can let PostgreSQL prune a stable scalar call.
// The non-null predicate on PostgREST's scalar result and exact count force
// evaluation; fail closed if the gateway cannot provide that proof.
export const ACTIVE_RPC="/rest/v1/rpc/fleet_purchase_company_catalog?pgrst_scalar=not.is.null";

export function createFleetPresenceHandler({pool,fetcher=globalThis.fetch,record=recordPresence,publishableKey=process.env.FLEET_SUPABASE_PUBLISHABLE_KEY}){
 return async(req,res)=>{
  const fail=(status,error)=>res.status(status).json({error});
  try{
   if(!ORIGINS.has(req.headers.origin))return fail(403,"origin_not_allowed");
   const auth=req.headers.authorization||"";
   if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return fail(401,"invalid_bearer_format");
   if(typeof publishableKey!=="string"||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))return fail(503,"presence_not_configured");
   const headers={Authorization:auth,apikey:publishableKey,Accept:"application/json","Cache-Control":"no-store"};
   const options={headers,redirect:"error",cache:"no-store"};
   const identity=await fetcher(BASE+"/auth/v1/user",{...options,signal:AbortSignal.timeout(7000)});
   if(!identity.ok)return fail([401,403].includes(identity.status)?401:503,"identity_rejected");
   const user=await identity.json();
   const account=typeof user?.email==="string"?ACCOUNT.exec(user.email):null;
   if(!user||typeof user.id!=="string"||!UUID.test(user.id)||user.role!=="authenticated"||user.is_anonymous===true||!account)return fail(401,"identity_not_eligible");
   const active=await fetcher(BASE+ACTIVE_RPC,{...options,method:"HEAD",headers:{...headers,Prefer:"count=exact"},signal:AbortSignal.timeout(7000)});
   if(!active.ok)return fail([401,403].includes(active.status)?403:503,"profile_rejected");
   // Never read the RPC body, request a full snapshot, or fall back to Auth alone.
   if(active.status!==200||active.headers.get("content-range")!=="0-0/1")return fail(503,"profile_verification_unavailable");
   const userKey=createHash("sha256").update(FLEET_APP_ID+":"+user.id).digest("hex");
   await record(pool,FLEET_APP_ID,userKey,{account:account[1],device:browserDevice(req.headers["user-agent"])});
   return res.sendStatus(204);
  }catch{return fail(503,"presence_unavailable")}
 };
}
