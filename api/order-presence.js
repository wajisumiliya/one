import {createHash} from "node:crypto";
import {recordPresence,browserDevice,orderAccountLabel} from "./presence-monitor.js";

export const ORDER_APP_ID="00000000-0000-4000-8000-000000000004";
const ORIGINS=new Set(["https://hasanione.com","https://www.hasanione.com"]);
const BASE="https://iqyjgshynxdjujcnqvxp.supabase.co";
// Existing publishable project key. Never use a service-role key here.
const PUBLISHABLE_KEY="sb_publishable_Z3cnf3_ZsNW6y6bHlfJIsg_XqpP4nwQ";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createOrderPresenceHandler({pool,fetcher=globalThis.fetch,record=recordPresence}){
 return async(req,res)=>{
  const fail=(status,error)=>res.status(status).json({error});
  try{
   if(!ORIGINS.has(req.headers.origin))return fail(403,"origin_not_allowed");
   const auth=req.headers.authorization||"";
   if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return fail(401,"invalid_bearer_format");
   const headers={Authorization:auth,apikey:PUBLISHABLE_KEY};
   const get=path=>fetcher(BASE+path,{headers,redirect:"error",signal:AbortSignal.timeout(7000)});
   const identity=await get("/auth/v1/user");
   if(!identity.ok)return fail([401,403].includes(identity.status)?401:503,"identity_rejected");
   const user=await identity.json();
   if(!user||typeof user.id!=="string"||!UUID.test(user.id)||user.is_anonymous===true)return fail(401,"identity_not_eligible");
   // Query only the authenticated caller's own profile under existing RLS.
   // Do not accept user or branch identifiers from the browser request body.
   const profile=await get("/rest/v1/profiles?select=id,disabled,full_name&id=eq."+encodeURIComponent(user.id));
   if(!profile.ok)return fail([401,403].includes(profile.status)?403:503,"profile_rejected");
   const rows=await profile.json();
   if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==user.id||rows[0].disabled!==false)return fail(403,"profile_not_active");
   const userKey=createHash("sha256").update(ORDER_APP_ID+":"+user.id).digest("hex");
   await record(pool,ORDER_APP_ID,userKey,{account:orderAccountLabel(user.email),name:rows[0].full_name,device:browserDevice(req.headers["user-agent"])});
   return res.sendStatus(204);
  }catch{return fail(503,"presence_unavailable")}
 };
}

// Order, Uniform and Fleet authenticate directly; do not require the independent source-publisher
// secret to display previously verified activity. Other applications unchanged.
export function onlinePresenceSummary(row,keys){
 const configured=row.app_id===ORDER_APP_ID||row.app_id==="00000000-0000-4000-8000-000000000005"||row.app_id==="00000000-0000-4000-8000-000000000007"||(typeof keys[row.app_id]==="string"&&keys[row.app_id].length>=32);
 return {app_id:row.app_id,active_users:configured&&row.last_active_at?row.active_users:null,last_active_at:row.last_active_at};
}
