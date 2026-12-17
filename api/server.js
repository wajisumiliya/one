import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import pg from "pg";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import { recordPresence, browserDevice, orderAccountLabel, purgePresenceDetails } from "./presence-monitor.js";

import { initCommandCentre, runCommandChecks, commandHealth, commandAnalytics, HEALTH_INTERVAL_MS, validateBranchSnapshot, saveBranchSnapshot, getBranchSnapshots } from "./command-centre.js";

const { Pool } = pg;
const app = express();
const PORT = Number(process.env.PORT || 3000);
const ORIGINS = (process.env.FRONTEND_ORIGIN || "").split(",").map(s=>s.trim()).filter(Boolean);
const SECRET = process.env.JWT_SECRET;
const PASSWORD = process.env.ADMIN_PASSWORD;
const DATABASE_URL = process.env.DATABASE_URL;
if (!SECRET || SECRET.length < 32 || !PASSWORD || PASSWORD.length < 12 || !DATABASE_URL) {
  console.error("Missing DATABASE_URL, strong ADMIN_PASSWORD (12+ chars), or JWT_SECRET (32+ chars).");
  process.exit(1);
}
const pool = new Pool({connectionString:DATABASE_URL,ssl:process.env.PG_SSL === "false" ? false : {rejectUnauthorized:process.env.PG_SSL_REJECT_UNAUTHORIZED !== "false"}});
app.disable("x-powered-by");
app.set("trust proxy",1);
app.use(helmet());
app.use(cors({origin(origin,callback) {
  if (!origin || ORIGINS.includes(origin)) return callback(null,true);
  return callback(new Error("Origin not permitted"));
}}));
app.use(express.json({limit:"20kb"}));
app.use("/api", rateLimit({windowMs:60_000,limit:120,skip:req=>req.path==="/authenticated-presence",standardHeaders:"draft-7",legacyHeaders:false}));
app.use(["/api/admin/login","/api/admin/presence/login"],rateLimit({windowMs:15*60_000,limit:8,standardHeaders:"draft-7",legacyHeaders:false}));
app.use((req,res,next)=>{res.set("Cache-Control","no-store");next()});
const allowed = new Set(["https:"]);
const defaults = [
 ["PO Tracker","Monitor and manage purchase orders efficiently.","https://hasani-po-tracker.pages.dev/","#0749d6","assets/app0.webp"],
 ["School Purchase","Manage school purchasing and supplies.","https://hasani-school-purchase.pages.dev/","#e99a00","assets/app1.webp"],
 ["Quotation","Create, track and manage customer quotations.","https://hbquo.pages.dev/","#008b9c","assets/app2.webp"],
 ["Order System","Process customer orders and track fulfilment.","https://hasani-orders.pages.dev/","#d51c2c","assets/app3.webp"],
 ["Uniform Tracker","Manage uniform stock, sizes and branch inventory.","https://hbuni.pages.dev/","#9220c8","assets/app4.webp"],
 ["Company Asset System","Track and manage company assets and equipment.","https://hbasets.pages.dev/","#552ad5","assets/app5.webp"],
 ["Fleet Care","Manage vehicle records, maintenance and fleet operations.","https://hbfleet.pages.dev/","#008c42","assets/app6.webp"],
 ["Hasani Books Payroll","Manage employee attendance, payroll and payslips.","https://hasanihub.onrender.com/","#2463c6","assets/app7.webp"]
];
const appHosts=(process.env.APP_ALLOWED_HOSTS||"pages.dev,onrender.com").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
function safeAppHost(host) {
 const h=String(host).toLowerCase();
 return appHosts.some(allowed=>h===allowed||h.endsWith("."+allowed));
}
function validUrl(url){
 try {
  if(typeof url!=="string"||url.length>500)return false;
  const u=new URL(url);
  return allowed.has(u.protocol)&&safeAppHost(u.hostname)&&!u.username&&!u.password&&u.port==="";
 }catch{return false}
}
function validImage(v){return typeof v==="string" && /^assets\/[a-zA-Z0-9._-]+\.(?:webp|png|jpg|jpeg|svg)$/.test(v)}
function equalPassword(input) {
 if(typeof input!=="string"||input.length>512) return false;
 const left=createHash("sha256").update(input).digest();
 const right=createHash("sha256").update(PASSWORD).digest();
 return timingSafeEqual(left,right);
}
async function init(){
 await pool.query(`CREATE TABLE IF NOT EXISTS apps (
 id uuid PRIMARY KEY, title varchar(100) NOT NULL, description varchar(300) NOT NULL DEFAULT '',
 url varchar(500) NOT NULL, color varchar(16) NOT NULL DEFAULT '#1550a3',
 image varchar(150) NOT NULL, sort_order integer NOT NULL DEFAULT 0,
 enabled boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS announcements(
 id uuid PRIMARY KEY, title varchar(120) NOT NULL, body varchar(1500) NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE TABLE IF NOT EXISTS launches(
 id bigserial PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS idx_launches_date ON launches(created_at);
 ALTER TABLE launches ADD COLUMN IF NOT EXISTS session_id uuid;
 CREATE INDEX IF NOT EXISTS idx_launches_recent_app ON launches(app_id,created_at);
 CREATE TABLE IF NOT EXISTS portal_presence(
 session_id uuid PRIMARY KEY,
 last_seen timestamptz NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS idx_portal_presence_last_seen ON portal_presence(last_seen);
 CREATE TABLE IF NOT EXISTS authenticated_app_presence(app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE, user_key text NOT NULL, last_seen timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(app_id,user_key));
 ALTER TABLE authenticated_app_presence ADD COLUMN IF NOT EXISTS account_label varchar(256);
 ALTER TABLE authenticated_app_presence ADD COLUMN IF NOT EXISTS display_name varchar(256);
 ALTER TABLE authenticated_app_presence ADD COLUMN IF NOT EXISTS device_type varchar(40);
 ALTER TABLE authenticated_app_presence ADD COLUMN IF NOT EXISTS active_since timestamptz;
 CREATE INDEX IF NOT EXISTS idx_auth_presence_last_seen ON authenticated_app_presence(last_seen);
 CREATE TABLE IF NOT EXISTS app_checks(
 app_id uuid PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,
 state varchar(16) NOT NULL, status_code integer, checked_at timestamptz NOT NULL DEFAULT now()
 );`);
 for(let i=0;i<defaults.length;i++){
  const [title,description,url,color,image]=defaults[i];
  const id=`00000000-0000-4000-8000-${String(i+1).padStart(12,"0")}`;
  await pool.query("INSERT INTO apps(id,title,description,url,color,image,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING",
   [id,title,description,url,color,image,i]);
 }
}
function admin(req,res,next) {
 const h=req.headers.authorization||"";
 if(!h.startsWith("Bearer ")) return res.status(401).json({error:"Login required"});
 try{const decoded=jwt.verify(h.slice(7),SECRET,{algorithms:["HS256"],issuer:"hasani-workspace"});if(decoded.role!=="admin")throw Error();next()}
 catch {res.status(401).json({error:"Session expired or invalid"})}
}
function validateApp(v){
 if(!v||typeof v.title!=="string"||!v.title.trim()||v.title.length>100)return {error:"Application name is required (maximum 100 characters)."};
 if(typeof v.description!=="string"||v.description.length>300)return {error:"Description must be 300 characters or fewer."};
 if(typeof v.url!=="string"||!validUrl(v.url)){
   let hostname="";
   try{hostname=new URL(v?.url).hostname.toLowerCase()}catch{}
   if(hostname&&!safeAppHost(hostname))return {error:"Application domain is not allowed: "+hostname+". Add this verified public hostname to APP_ALLOWED_HOSTS in the Render backend environment."};
   return {error:"Enter a complete HTTPS application URL with no embedded credentials or custom port."};
 }
 if(typeof v.color!=="string"||!/^#[0-9a-fA-F]{6}$/.test(v.color))return {error:"Accent colour must be a six-digit hex value."};
 if(!validImage(v.image))return {error:"Screenshot path must be an assets/ filename ending in .webp, .png, .jpg, .jpeg or .svg."};
 if(!Number.isInteger(v.sort_order)||v.sort_order<0||v.sort_order>999)return {error:"Display order must be a whole number from 0 to 999."};
 if(typeof v.enabled!=="boolean")return {error:"Visible must be Yes or No."};
 return {data:{title:v.title.trim(),description:v.description.trim(),url:v.url,color:v.color,image:v.image,sort_order:v.sort_order,enabled:v.enabled}};
}
// Server-to-server only; each application must validate its own session before reporting.
app.post("/api/authenticated-presence",rateLimit({windowMs:60000,limit:3000,standardHeaders:"draft-7",legacyHeaders:false}),async(req,res,next)=>{try{
 const {app_id,user_id}=req.body||{};
 if(typeof app_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(app_id)||typeof user_id!=="string"||!user_id||user_id.length>256)return res.status(400).json({error:"Invalid presence"});
 const keys=JSON.parse(process.env.APP_PRESENCE_KEYS||"{}");
 const expected=Object.hasOwn(keys,app_id)?keys[app_id]:null;
 const supplied=req.headers.authorization||"";
 if(typeof expected!=="string"||expected.length<32||!timingSafeEqual(createHash("sha256").update(supplied).digest(),createHash("sha256").update("Bearer "+expected).digest()))return res.sendStatus(401);
 const userKey=createHash("sha256").update(app_id+":"+user_id).digest("hex");
 await recordPresence(pool,app_id,userKey,{account:req.body?.account_label,name:req.body?.display_name,device:req.body?.device_type});
 res.sendStatus(204);
}catch{return res.sendStatus(503)}});
// Order System: verify the caller's existing Supabase session and own active profile.
const ORDER_APP_ID="00000000-0000-4000-8000-000000000004";
app.post("/api/order-presence",async(req,res,next)=>{try{
 const origin=req.headers.origin;
 if(!["https://hasanione.com","https://www.hasanione.com"].includes(origin))return res.sendStatus(403);
 const auth=req.headers.authorization||"";
 if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return res.sendStatus(401);
 const base="https://iqyjgshynxdjujcnqvxp.supabase.co";
 const headers={Authorization:auth,apikey:"sb_publishable_Z3cnf3_ZsNW6y6bHlfJIsg_XqpP4nwQ"};
 const get=path=>fetch(base+path,{headers,redirect:"error",signal:AbortSignal.timeout(7000)});
 const identity=await get("/auth/v1/user");
 if(!identity.ok)return res.sendStatus(identity.status===401||identity.status===403?401:503);
 const user=await identity.json();
 if(typeof user.id!=="string"||!/^[0-9a-f-]{36}$/i.test(user.id))return res.sendStatus(401);
 const profile=await get("/rest/v1/profiles?select=id,disabled,full_name&id=eq."+encodeURIComponent(user.id));
 if(!profile.ok)return res.sendStatus(profile.status===401||profile.status===403?403:503);
 const rows=await profile.json();
 if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==user.id||rows[0].disabled!==false)return res.sendStatus(403);
 const userKey=createHash("sha256").update(ORDER_APP_ID+":"+user.id).digest("hex");
 await recordPresence(pool,ORDER_APP_ID,userKey,{account:orderAccountLabel(user.email),name:rows[0].full_name,device:browserDevice(req.headers["user-agent"])});
 return res.sendStatus(204);
}catch{ return res.sendStatus(503); }});
// Uniform Tracker: verify the existing user token and app_profile RPC.
const UNIFORM_APP_ID="00000000-0000-4000-8000-000000000005";
app.post("/api/uniform-presence",async(req,res)=>{try{
 if(!["https://hasanione.com","https://www.hasanione.com"].includes(req.headers.origin))return res.sendStatus(403);
 const auth=req.headers.authorization||"";
 if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return res.status(401).json({error:"invalid_bearer_format"});
 const base="https://bbvgmsvdbhjolkgomyib.supabase.co";
 const headers={Authorization:auth,apikey:"sb_publishable_CxyqxWlQGEwqq_9MFKU1CA_ur3suqaq"};
 const identity=await fetch(base+"/auth/v1/user",{headers,redirect:"error",signal:AbortSignal.timeout(7000)});
 if(!identity.ok)return res.status([401,403].includes(identity.status)?401:503).json({error:"supabase_identity_rejected",upstream_status:identity.status});
 const user=await identity.json();
 if(typeof user.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id))return res.status(401).json({error:"invalid_identity_id"});
 if(user.is_anonymous===true)return res.status(401).json({error:"anonymous_identity"});
 const profile=await fetch(base+"/rest/v1/rpc/app_profile",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:"{}",redirect:"error",signal:AbortSignal.timeout(7000)});
 if(!profile.ok)return res.sendStatus([401,403].includes(profile.status)?403:503);
 const p=await profile.json();
 if(!p||p.id!==user.id||p.active!==true||!["HQ_ADMIN","BRANCH_STAFF"].includes(p.role))return res.sendStatus(403);
 const userKey=createHash("sha256").update(UNIFORM_APP_ID+":"+user.id).digest("hex");
 await recordPresence(pool,UNIFORM_APP_ID,userKey,{account:p.username||user.email,name:p.name,device:browserDevice(req.headers["user-agent"])});
 return res.sendStatus(204);
}catch{return res.sendStatus(503)}});
const ASSET_APP_ID="00000000-0000-4000-8000-000000000006";
app.post("/api/asset-presence",async(req,res)=>{try{
 if(!["https://hasanione.com","https://www.hasanione.com"].includes(req.headers.origin))return res.sendStatus(403);
 const auth=req.headers.authorization||"";
 if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return res.status(401).json({error:"invalid_bearer_format"});
 const base="https://yxbjxshtnrigqhrrgwlc.supabase.co";
 const headers={Authorization:auth,apikey:"sb_publishable_0aL__5jzWQ6eL41wXrCuEA_yXz0SQM0"};
 const get=path=>fetch(base+path,{headers,redirect:"error",signal:AbortSignal.timeout(7000)});
 const identity=await get("/auth/v1/user");
 if(!identity.ok)return res.status([401,403].includes(identity.status)?401:503).json({error:"identity_rejected",upstream_status:identity.status});
 const user=await identity.json();
 if(typeof user.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)||user.is_anonymous===true)return res.status(401).json({error:"identity_not_eligible"});
 const profile=await get("/rest/v1/profiles?select=id,is_active,full_name&id=eq."+encodeURIComponent(user.id));
 if(!profile.ok)return res.status([401,403].includes(profile.status)?403:503).json({error:"profile_rejected",upstream_status:profile.status});
 const rows=await profile.json();
 if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==user.id||rows[0].is_active!==true)return res.status(403).json({error:"profile_not_active"});
 const userKey=createHash("sha256").update(ASSET_APP_ID+":"+user.id).digest("hex");
 await recordPresence(pool,ASSET_APP_ID,userKey,{account:user.email,name:rows[0].full_name,device:browserDevice(req.headers["user-agent"])});
 return res.sendStatus(204);
}catch{return res.status(503).json({error:"presence_unavailable"})}});
app.get("/api/authenticated-online",async(req,res,next)=>{try{
 const keys=JSON.parse(process.env.APP_PRESENCE_KEYS||"{}");
 const q=await pool.query("SELECT a.id AS app_id,count(p.user_key) FILTER (WHERE p.last_seen>now()-interval '90 seconds')::int AS active_users,max(p.last_seen) AS last_active_at FROM apps a LEFT JOIN authenticated_app_presence p ON p.app_id=a.id WHERE a.enabled=true GROUP BY a.id");
 const apps=q.rows.map(a=>({app_id:a.app_id,active_users:typeof keys[a.app_id]==="string"&&keys[a.app_id].length>=32&&a.last_active_at?a.active_users:null,last_active_at:a.last_active_at}));
 res.json({apps,complete:apps.every(a=>a.active_users!==null),total_app_users:apps.reduce((n,a)=>n+(a.active_users||0),0),window_seconds:90});
}catch(e){next(e)}});
app.get("/api/health",async(req,res)=>{try{await pool.query("SELECT 1");res.json({ok:true})}catch{res.status(503).json({ok:false})}});
app.get("/api/public",async(req,res,next)=>{try{
 const [a,n,c]=await Promise.all([
  pool.query("SELECT id,title,description,url,color,image,sort_order,enabled FROM apps WHERE enabled=true ORDER BY sort_order,title"),
  pool.query("SELECT id,title,body,created_at FROM announcements WHERE enabled=true ORDER BY created_at DESC LIMIT 5"),
  pool.query("SELECT app_id,state,status_code,checked_at FROM app_checks")
 ]);
 res.json({apps:a.rows,announcements:n.rows,status:c.rows,updated_at:new Date().toISOString()});
}catch(e){next(e)}});
// Anonymous, short-lived browser-tab presence; does not collect identities or IPs.
const PRESENCE_SECONDS=65;
app.post("/api/presence",async(req,res,next)=>{try{
 const id=req.body?.session_id;
 if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
   return res.status(400).json({error:"Invalid session"});
 await pool.query("INSERT INTO portal_presence(session_id,last_seen) VALUES ($1,now()) ON CONFLICT(session_id) DO UPDATE SET last_seen=now()",[id]);
 res.status(204).end();
}catch(e){next(e)}});
app.delete("/api/presence/:id",async(req,res,next)=>{try{
 const id=req.params.id;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
   return res.status(400).json({error:"Invalid session"});
 await pool.query("DELETE FROM portal_presence WHERE session_id=$1",[id]);
 res.status(204).end();
}catch(e){next(e)}});
// Public aggregate only: no identifiers, locations, or individual session details.
app.get("/api/online",async(req,res,next)=>{try{
 const r=await pool.query("SELECT count(*)::int AS active_sessions FROM portal_presence WHERE last_seen > now() - ($1::int * interval '1 second')",[PRESENCE_SECONDS]);
 res.json({active_sessions:r.rows[0].active_sessions,window_seconds:PRESENCE_SECONDS,measured_at:new Date().toISOString()});
}catch(e){next(e)}});
app.get("/api/admin/online",admin,async(req,res,next)=>{try{
 const r=await pool.query("SELECT count(*)::int AS active_sessions FROM portal_presence WHERE last_seen > now() - ($1::int * interval '1 second')",[PRESENCE_SECONDS]);
 res.json({active_sessions:r.rows[0].active_sessions,window_seconds:PRESENCE_SECONDS,measured_at:new Date().toISOString(),scope:"Hasani Workspace browser tabs, not logged-in users or activity inside external apps"});
}catch(e){next(e)}});
// A recent launch is an observation, not proof that the user remains logged in to the external app.
const RECENT_ACCESS_MINUTES=5;
app.get("/api/app-activity",async(req,res,next)=>{try{
 const q=await pool.query(`SELECT a.id AS app_id,
 (SELECT count(DISTINCT l.session_id)::int
  FROM launches l WHERE l.app_id=a.id
  AND l.session_id IS NOT NULL
  AND l.created_at > now() - ($1::int * interval '1 minute')) AS recently_opened_sessions,
 (SELECT max(l.created_at) FROM launches l WHERE l.app_id=a.id) AS last_access_at
 FROM apps a WHERE a.enabled=true`,[RECENT_ACCESS_MINUTES]);
 res.json({window_minutes:RECENT_ACCESS_MINUTES,apps:q.rows,updated_at:new Date().toISOString(),
 note:"Recent counts are portal launch sessions. Last access is the latest recorded portal launch timestamp for each app. Neither proves users remain signed in to external applications."});
}catch(e){next(e)}});
app.post("/api/launch",async(req,res,next)=>{try{
 if(!/^[0-9a-f-]{36}$/i.test(String(req.body?.id||"")))return res.status(400).json({error:"Invalid app"});
 const sid=req.body?.session_id;
 if(sid!==undefined && (typeof sid!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sid)))
   return res.status(400).json({error:"Invalid session"});
 const q=await pool.query("INSERT INTO launches(app_id,session_id) SELECT id,$2::uuid FROM apps WHERE id=$1 AND enabled=true RETURNING id",[req.body.id,sid||null]);
 if(!q.rowCount)return res.status(404).json({error:"Application not found"});
 res.status(202).json({recorded:true});
}catch(e){next(e)}});
// Read-only, short-lived session, separate from application-management privileges.
function presenceAdmin(req,res,next){
 const h=req.headers.authorization||"";
 if(!h.startsWith("Bearer "))return res.status(401).json({error:"Login required"});
 try{
  const claim=jwt.verify(h.slice(7),SECRET,{algorithms:["HS256"],issuer:"hasani-workspace"});
  if(claim.role!=="presence-admin")throw Error();
  next();
 }catch{res.status(401).json({error:"Session expired or invalid"})}
}
app.post("/api/admin/presence/login",(req,res)=>{
 if(!equalPassword(req.body?.password))return res.status(401).json({error:"Incorrect password"});
 const token=jwt.sign({role:"presence-admin"},SECRET,{algorithm:"HS256",expiresIn:"15m",issuer:"hasani-workspace"});
 res.json({token,expires_in:900});
});
app.get("/api/admin/presence/users",presenceAdmin,async(req,res,next)=>{try{
 const result=await pool.query(`SELECT a.id AS app_id,a.title AS application,
 p.account_label,p.display_name,p.device_type,
 p.active_since,p.last_seen,
 (p.last_seen>now()-interval '90 seconds') AS online,
 left(p.user_key,8) AS account_ref,
 count(*) OVER()::int AS total_rows
 FROM authenticated_app_presence p JOIN apps a ON a.id=p.app_id
 WHERE a.enabled=true AND p.last_seen>now()-interval '24 hours'
 ORDER BY online DESC,p.last_seen DESC LIMIT 2000`);
 const apps=await pool.query("SELECT id,title FROM apps WHERE enabled=true ORDER BY sort_order,title");
 const total=result.rows[0]?.total_rows||0;
 res.json({users:result.rows.map(({total_rows,...row})=>row),apps:apps.rows,window_seconds:90,retention_hours:24,truncated:total>2000,observed_at:new Date().toISOString()});
}catch(e){next(e)}});
// The command centre uses the same short-lived, read-only monitor authorization.
app.get("/api/admin/presence/command-health",presenceAdmin,async(req,res,next)=>{try{
 const start=performance.now();await pool.query("SELECT 1");const database_ms=Math.round(performance.now()-start);
 res.json({...await commandHealth(pool,{includeIncidents:true}),database_ms});
}catch(e){next(e)}});
app.get("/api/admin/presence/command-analytics",presenceAdmin,async(req,res,next)=>{try{
 res.json(await commandAnalytics(pool,Number(req.query.days)));
}catch(e){next(e)}});
// Branch publishers must aggregate locally. This endpoint rejects individual records.
app.post("/api/command/branch-snapshot",async(req,res)=>{try{
 const snapshot=validateBranchSnapshot(req.body);
 if(!snapshot)return res.status(400).json({error:"Invalid aggregate snapshot"});
 const keys=JSON.parse(process.env.APP_PRESENCE_KEYS||"{}");
 const expected=Object.hasOwn(keys,snapshot.app_id)?keys[snapshot.app_id]:null;
 if(typeof expected!=="string"||expected.length<32||!timingSafeEqual(createHash("sha256").update(req.headers.authorization||"").digest(),createHash("sha256").update("Bearer "+expected).digest()))return res.sendStatus(401);
 return res.sendStatus(await saveBranchSnapshot(pool,snapshot)?204:404);
}catch{return res.sendStatus(503)}});
app.get("/api/admin/presence/command-branches",presenceAdmin,async(req,res,next)=>{try{
 res.json(await getBranchSnapshots(pool));
}catch(e){next(e)}});
// Public TV status exposes only service reachability and matches the existing public
// aggregate count policy; it never returns identities, device information or history.
app.get("/api/command-status",async(req,res,next)=>{try{
 const health=await commandHealth(pool);
 res.json({apps:health.apps.map(({app_id,title,health,checked_at})=>({app_id,title,health,checked_at})),observed_at:health.observed_at});
}catch(e){next(e)}});
app.post("/api/admin/login",(req,res)=>{
 if(!equalPassword(req.body?.password))return res.status(401).json({error:"Incorrect password"});
 const token=jwt.sign({role:"admin"},SECRET,{algorithm:"HS256",expiresIn:"4h",issuer:"hasani-workspace"});
 res.json({token,expires_in:14400});
});
app.get("/api/admin/apps",admin,async(req,res,next)=>{try{res.json((await pool.query("SELECT * FROM apps ORDER BY sort_order,title")).rows)}catch(e){next(e)}});
app.post("/api/admin/apps",admin,async(req,res,next)=>{try{
 const validation=validateApp(req.body);if(validation.error)return res.status(400).json({error:validation.error});const a=validation.data;
 const id=randomUUID();const r=await pool.query("INSERT INTO apps(id,title,description,url,color,image,sort_order,enabled) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
 [id,a.title,a.description,a.url,a.color,a.image,a.sort_order,a.enabled]);res.status(201).json(r.rows[0]);
}catch(e){next(e)}});
app.put("/api/admin/apps/:id",admin,async(req,res,next)=>{try{
 const validation=validateApp(req.body);if(validation.error)return res.status(400).json({error:validation.error});const a=validation.data;
 const q=await pool.query("UPDATE apps SET title=$2,description=$3,url=$4,color=$5,image=$6,sort_order=$7,enabled=$8 WHERE id=$1 RETURNING *",
 [req.params.id,a.title,a.description,a.url,a.color,a.image,a.sort_order,a.enabled]);
 if(!q.rowCount)return res.status(404).json({error:"Not found"});res.json(q.rows[0]);
}catch(e){next(e)}});
app.delete("/api/admin/apps/:id",admin,async(req,res,next)=>{try{
 const r=await pool.query("DELETE FROM apps WHERE id=$1 RETURNING id",[req.params.id]);
 if(!r.rowCount)return res.status(404).json({error:"Not found"});
 res.json({deleted:true});
}catch(e){next(e)}});
app.get("/api/admin/announcements",admin,async(req,res,next)=>{try{
 res.json((await pool.query("SELECT * FROM announcements ORDER BY created_at DESC")).rows);
}catch(e){next(e)}});
app.post("/api/admin/announcements",admin,async(req,res,next)=>{try{
 const {title,body,enabled}=req.body||{};
 if(typeof title!=="string"||!title.trim()||title.length>120||typeof body!=="string"||!body.trim()||body.length>1500||typeof enabled!=="boolean")return res.status(400).json({error:"Invalid announcement"});
 const r=await pool.query("INSERT INTO announcements(id,title,body,enabled) VALUES ($1,$2,$3,$4) RETURNING *",
 [randomUUID(),title.trim(),body.trim(),enabled]);res.status(201).json(r.rows[0]);
}catch(e){next(e)}});
app.put("/api/admin/announcements/:id",admin,async(req,res,next)=>{try{
 const {title,body,enabled}=req.body||{};
 if(typeof title!=="string"||!title.trim()||title.length>120||typeof body!=="string"||!body.trim()||body.length>1500||typeof enabled!=="boolean")return res.status(400).json({error:"Invalid announcement"});
 const r=await pool.query("UPDATE announcements SET title=$2,body=$3,enabled=$4 WHERE id=$1 RETURNING *",[req.params.id,title.trim(),body.trim(),enabled]);
 if(!r.rowCount)return res.status(404).json({error:"Not found"});res.json(r.rows[0]);
}catch(e){next(e)}});
app.delete("/api/admin/announcements/:id",admin,async(req,res,next)=>{try{
 const r=await pool.query("DELETE FROM announcements WHERE id=$1 RETURNING id",[req.params.id]);
 if(!r.rowCount)return res.status(404).json({error:"Not found"});res.json({deleted:true});
}catch(e){next(e)}});
app.get("/api/admin/reports",admin,async(req,res,next)=>{try{
 const days=Math.max(1,Math.min(90,Math.floor(Number(req.query.days)||30)));
 const [byApp,byDay]=await Promise.all([
 pool.query("SELECT a.id,a.title,count(l.id)::int AS launches FROM apps a LEFT JOIN launches l ON a.id=l.app_id AND l.created_at >= now()-($1::int * interval '1 day') GROUP BY a.id,a.title ORDER BY launches DESC,a.title",[days]),
 pool.query("SELECT date_trunc('day',created_at)::date AS day,count(*)::int AS launches FROM launches WHERE created_at >= now()-($1::int * interval '1 day') GROUP BY 1 ORDER BY 1",[days])
 ]);
 res.json({days,by_app:byApp.rows,by_day:byDay.rows,note:"Counts represent portal launch taps, not employee identities or activity inside apps."});
}catch(e){next(e)}});
function checkTarget(url) {
 const u=new URL(url);
 if(!validUrl(url))throw Error("Invalid URL");
 return u;
}
async function checkOne(a){
 const start=new URL(a.url);
 let u=start;
 let state="offline",statusCode=null;
 for(let hops=0;hops<3;hops++){
  // Only inspect configured external HTTPS app domains; no private targets or credentials.
  const host=u.hostname.toLowerCase();
  if(!safeAppHost(host)||u.protocol!=="https:"||u.port)break;
  try{
   const r=await fetch(u,{method:"GET",redirect:"manual",signal:AbortSignal.timeout(7000),headers:{"User-Agent":"HasaniWorkspaceStatus/1.0"}});
   statusCode=r.status;
   if(r.status>=200&&r.status<400){state="online";break}
   if(r.status>=300&&r.status<400&&r.headers.get("location")){
     const next=new URL(r.headers.get("location"),u);
     if(next.origin!==start.origin)break;
     u=next;continue;
   }
   if(r.status===401||r.status===403){state="online";break}
   break;
  }catch{break}
 }
 await pool.query("INSERT INTO app_checks(app_id,state,status_code,checked_at) VALUES ($1,$2,$3,now()) ON CONFLICT(app_id) DO UPDATE SET state=$2,status_code=$3,checked_at=now()",[a.id,state,statusCode]);
}
async function monitor(){
 const client=await pool.connect();
 let locked=false;
 try{
  const lock=await client.query("SELECT pg_try_advisory_lock(823422)::boolean AS acquired");
  locked=lock.rows[0].acquired;
  if(!locked)return;
  const apps=(await client.query("SELECT id,url FROM apps WHERE enabled=true ORDER BY sort_order LIMIT 50")).rows;
  for(const a of apps)await checkOne(a);
 }finally{
  if(locked)await client.query("SELECT pg_advisory_unlock(823422)");
  client.release();
 }
}
app.post("/api/admin/check-now",admin,async(req,res)=>{try{await monitor();const commandChecked=await runCommandChecks(pool);res.json({checked:true,command_checked:commandChecked})}catch{res.status(500).json({error:"Monitoring failed"})}});
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:"Server error"})});
await init();
await initCommandCentre(pool);
await purgePresenceDetails(pool).catch(()=>console.error("Presence detail cleanup failed"));
setInterval(()=>purgePresenceDetails(pool).catch(()=>console.error("Presence detail cleanup failed")),60_000);
app.listen(PORT,"0.0.0.0",()=>console.log("Workspace API listening on "+PORT));
setTimeout(()=>monitor().catch(console.error),3000);
setTimeout(()=>runCommandChecks(pool).catch(()=>console.error("Command centre check failed")),5000);
setInterval(()=>runCommandChecks(pool).catch(()=>console.error("Command centre check failed")),HEALTH_INTERVAL_MS);
setInterval(()=>monitor().catch(console.error),5*60*1000);
setInterval(()=>pool.query("DELETE FROM portal_presence WHERE last_seen < now() - interval '1 day'").catch(console.error),60*60*1000);
