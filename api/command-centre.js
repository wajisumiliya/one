import https from "node:https";
import {performance} from "node:perf_hooks";

// Fixed public workspace routes only. Never probe user-supplied hosts, private URLs,
// database URLs, or forward authentication headers to an application.
export const TARGETS = Object.freeze(Object.fromEntries(
 ["/po","/school/","/quo","/order","/uni","/asset","/fleet/","/payroll"].map((path,i)=>[
  "00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"),"https://www.hasanione.com"+path
 ])
));
// Quotation has one dedicated reader: reporting its branch would expose its activity.
const APP_IDS=Object.keys(TARGETS);
export const BRANCH_APP_IDS=new Set(APP_IDS.filter((_,i)=>i!==2));
// These publishers are called by the current frontend/backend. The others require
// an independently deployed source-side service that we cannot verify from GitHub.
const ACTIVE_PUBLISHERS=new Set([APP_IDS[0],APP_IDS[1],APP_IDS[7]]);
const SOURCE_REASONS=Object.freeze({
 [APP_IDS[2]]:"Single-reader privacy protection",
 [APP_IDS[3]]:"Source publisher disabled pending trusted deployment",
 [APP_IDS[4]]:"Source publisher disabled pending trusted deployment",
 [APP_IDS[5]]:"Source aggregate deployment and assignments not verified",
 [APP_IDS[6]]:"Direct presence has no trusted branch publisher"
});
export function branchReportState(row,keys={}){
 const id=row.app_id;
 const supported=BRANCH_APP_IDS.has(id);
 const configured=typeof keys?.[id]==="string"&&keys[id].length>=32;
 const fresh=Array.isArray(row.branches);
 let status,reason=null;
 if(!supported){status="unavailable";reason=SOURCE_REASONS[id]||"No trusted branch scope"}
 else if(configured&&fresh){status="fresh"}
 else if(configured&&row.reported_at){status="stale";reason=ACTIVE_PUBLISHERS.has(id)?"Last report expired":"Last report expired; source deployment unverified"}
 else if(!ACTIVE_PUBLISHERS.has(id)){status="unavailable";reason=SOURCE_REASONS[id]||"Source publisher not verified"}
 else if(!configured){status="not_configured";reason="Publisher key not configured"}
 else {status="awaiting";reason="No retained aggregate; waiting for source activity"}
 return {...row,branch_supported:supported,branch_status:status,branch_reason:reason,
  branches:status==="fresh"?row.branches:null};
}
export const HEALTH_INTERVAL_MS=5*60_000;
const OK = new Set(["reachable","protected"]);
// Only the two verified public Hasani hosts are permitted across redirects.
const ORIGINS=new Set(["https://www.hasanione.com","https://hasanione.com"]);
export function httpState(code){
 if(code>=200&&code<300)return "reachable";
 if(code===401||code===403)return "protected";
 if(code>=300&&code<400)return "redirect";
 return "unavailable";
}
function requestHeaders(url,timeout){
 return new Promise((resolve,reject)=>{
  const req=https.get(url,{headers:{"User-Agent":"HasaniWorkspaceHealth/3.0","Accept":"text/html"},agent:false},res=>{
   const cert=res.socket?.getPeerCertificate?.();
   const expires=Date.parse(cert?.valid_to||"");
   resolve({code:res.statusCode,location:res.headers.location,certExpires:Number.isFinite(expires)?new Date(expires).toISOString():null});
   res.destroy();
  });
  const timer=setTimeout(()=>req.destroy(new Error("timeout")),timeout);
  req.once("close",()=>clearTimeout(timer));req.once("error",reject);
 });
}
export async function probe(target,request=requestHeaders){
 const started=performance.now();let code=null,certExpires=null;
 try{
  let url=new URL(target);
  for(let n=0;n<4;n++){
   if(!ORIGINS.has(url.origin)||url.username||url.password)throw new Error("invalid target");
   const left=7000-Math.round(performance.now()-started);
   if(left<=0)throw new Error("timeout");
   const r=await request(url,left);code=r.code;certExpires=r.certExpires||certExpires;
   let state=httpState(code);
   if(state==="redirect"&&r.location&&n<3){
    const next=new URL(r.location,url);
    if(ORIGINS.has(next.origin)&&!next.username&&!next.password){
     // A redirect to the portal itself is not proof the requested application works.
     if(["/","/index.html","/workspace-desktop.html","/tv-premium-live.html"].includes(next.pathname))return {state:"redirect",code,ms:Math.round(performance.now()-started),certExpires};
     url=next;continue;
    }
   }
   return {state,code,ms:Math.round(performance.now()-started),certExpires};
  }
 }catch{}
 return {state:"unavailable",code,ms:Math.round(performance.now()-started),certExpires};
}
export function healthStatus(row,now=Date.now()){
 const checked=Date.parse(row.checked_at||"");
 if(!Number.isFinite(checked)||now-checked>15*60_000)return "unknown";
 if(OK.has(row.state))return row.response_ms>=1500?"slow":row.state;
 if(row.state==="redirect")return "redirect";
 return row.consecutive_failed>=2?"down":"checking";
}
export function makeAlerts(rows,now=Date.now()){
 const alerts=[];
 for(const r of rows){
  const status=healthStatus(r,now);
  if(["down","checking","slow","redirect","unknown"].includes(status))
   alerts.push({app_id:r.app_id,title:r.title,level:status==="down"?"critical":"warning",type:status});
 }
 const expiry=rows.map(r=>Date.parse(r.cert_expires_at||"")).filter(Number.isFinite).sort((a,b)=>a-b)[0];
 if(expiry&&expiry-now<30*86400000)alerts.push({title:"hasanione.com TLS certificate",level:expiry-now<7*86400000?"critical":"warning",type:"certificate",days:Math.floor((expiry-now)/86400000)});
 return alerts;
}
export async function initCommandCentre(pool){
 await pool.query(`CREATE TABLE IF NOT EXISTS command_health_samples(
 app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE, checked_at timestamptz NOT NULL DEFAULT now(),
 state varchar(16) NOT NULL, status_code integer, response_ms integer NOT NULL, cert_expires_at timestamptz,
 PRIMARY KEY(app_id,checked_at));
 CREATE INDEX IF NOT EXISTS command_health_age ON command_health_samples(checked_at);
 CREATE TABLE IF NOT EXISTS command_usage_daily (
 app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE, day date NOT NULL,
 peak_accounts integer NOT NULL, sample_count integer NOT NULL DEFAULT 1,
 PRIMARY KEY(app_id,day));
 CREATE INDEX IF NOT EXISTS command_usage_age ON command_usage_daily(day);
 CREATE TABLE IF NOT EXISTS command_branch_snapshots(
 app_id uuid PRIMARY KEY REFERENCES apps(id) ON DELETE CASCADE,
 branches jsonb NOT NULL,reported_at timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS command_incidents(
 id bigserial PRIMARY KEY, app_id uuid NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
 started_at timestamptz NOT NULL, detected_at timestamptz NOT NULL, recovered_at timestamptz);
 CREATE UNIQUE INDEX IF NOT EXISTS command_incident_open ON command_incidents(app_id) WHERE recovered_at IS NULL;`);
}
// Retain only per-application daily aggregate peaks, never individual activity histories.
export async function sampleUsage(db){
 await db.query(`INSERT INTO command_usage_daily(app_id,day,peak_accounts,sample_count)
 SELECT a.id,(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date,
 count(p.user_key) FILTER(WHERE p.last_seen>now()-interval '90 seconds')::int,1
 FROM apps a JOIN authenticated_app_presence p ON p.app_id=a.id WHERE a.enabled=true GROUP BY a.id
 ON CONFLICT(app_id,day) DO UPDATE SET peak_accounts=greatest(command_usage_daily.peak_accounts,EXCLUDED.peak_accounts),
 sample_count=command_usage_daily.sample_count+1`);
}
// A DB advisory lock avoids overlapping probes across instances.
export async function runCommandChecks(pool){
 const client=await pool.connect();let locked=false;
 try{
  const lock=await client.query("SELECT pg_try_advisory_lock(823423) AS acquired");
  locked=lock.rows[0].acquired;if(!locked)return false;
  const apps=(await client.query("SELECT id FROM apps WHERE enabled=true")).rows.filter(a=>Object.hasOwn(TARGETS,a.id));
  const results=await Promise.all(apps.map(async a=>[a.id,await probe(TARGETS[a.id])]));
  const checkedAt=new Date();
  for(const [id,r] of results){
   await client.query(
   "INSERT INTO command_health_samples(app_id,checked_at,state,status_code,response_ms,cert_expires_at) VALUES($1,$2,$3,$4,$5,$6)",
   [id,checkedAt,r.state,r.code,r.ms,r.certExpires]);
   await recordIncidentTransition(client,id,checkedAt,r.state);
  }
  await sampleUsage(client);
  await client.query("DELETE FROM command_health_samples WHERE checked_at<now()-interval '30 days'");
  await client.query("DELETE FROM command_usage_daily WHERE day<(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date-29");
  await client.query("DELETE FROM command_branch_snapshots WHERE reported_at<now()-interval '1 day'");
  await client.query("DELETE FROM command_incidents WHERE recovered_at<now()-interval '30 days'");
  return true;
 }finally{
  try{if(locked)await client.query("SELECT pg_advisory_unlock(823423)")}finally{client.release()}
 }
}
// Incident history is dashboard-only. A single failure does not open an
// incident; only a subsequent successful/protected response records recovery.
export async function recordIncidentTransition(db,id,checkedAt,state){
 if(state==="unavailable"){
  await db.query(`INSERT INTO command_incidents(app_id,started_at,detected_at)
   SELECT $1,min(checked_at),$2 FROM
   (SELECT state,checked_at FROM command_health_samples WHERE app_id=$1 ORDER BY checked_at DESC LIMIT 2) recent
   HAVING count(*)=2 AND bool_and(state='unavailable')
   ON CONFLICT(app_id) WHERE recovered_at IS NULL DO NOTHING`,[id,checkedAt]);
 }else if(OK.has(state)){
  await db.query("UPDATE command_incidents SET recovered_at=$2 WHERE app_id=$1 AND recovered_at IS NULL",[id,checkedAt]);
 }
}
export async function commandHealth(db,{includeIncidents=false}={}){
 const q=await db.query(`SELECT a.id AS app_id,a.title,
 latest.state,latest.status_code,latest.response_ms,latest.checked_at,latest.cert_expires_at,
 COALESCE(recent.failed,0)::int AS consecutive_failed,
 COALESCE(history.samples,0)::int AS samples_24h,COALESCE(history.up,0)::int AS reachable_24h
 FROM apps a
 LEFT JOIN LATERAL (SELECT * FROM command_health_samples WHERE app_id=a.id ORDER BY checked_at DESC LIMIT 1) latest ON true
 LEFT JOIN LATERAL (SELECT count(*) FILTER(WHERE state='unavailable') AS failed FROM
 (SELECT state FROM command_health_samples WHERE app_id=a.id ORDER BY checked_at DESC LIMIT 2) last_two) recent ON true
 LEFT JOIN LATERAL (SELECT count(*) AS samples,count(*) FILTER(WHERE state IN ('reachable','protected')) AS up
 FROM command_health_samples WHERE app_id=a.id AND checked_at>now()-interval '24 hours') history ON true
 WHERE a.enabled=true ORDER BY a.sort_order,a.title`);
 const rows=q.rows.map(r=>({...r,configured:Object.hasOwn(TARGETS,r.app_id),health:healthStatus(r)}));
 const result={apps:rows,alerts:makeAlerts(rows.filter(r=>r.configured)),observed_at:new Date().toISOString(),interval_seconds:300};
 if(includeIncidents){
  result.incidents=(await db.query(`SELECT i.app_id,a.title,i.started_at,i.detected_at,i.recovered_at
   FROM command_incidents i JOIN apps a ON a.id=i.app_id WHERE a.enabled=true
   ORDER BY (i.recovered_at IS NULL) DESC,i.detected_at DESC LIMIT 100`)).rows;
 }
 return result;
}
export async function commandAnalytics(db,days){
 days=[7,14,30].includes(days)?days:7;
 const [apps,daily,launches,devices]=await Promise.all([
 db.query("SELECT id,title FROM apps WHERE enabled=true ORDER BY sort_order,title"),
 db.query(`SELECT u.app_id,u.day::text,u.peak_accounts,u.sample_count FROM command_usage_daily u JOIN apps a ON a.id=u.app_id
 WHERE a.enabled=true AND u.day>=(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date-($1::int-1) ORDER BY u.day,u.app_id`,[days]),
 db.query(`SELECT l.app_id,(l.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date::text AS day,count(*)::int AS launches
 FROM launches l JOIN apps a ON a.id=l.app_id WHERE a.enabled=true AND
 l.created_at>=(((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date-($1::int-1))::timestamp AT TIME ZONE 'Asia/Kuala_Lumpur')
 GROUP BY 1,2 ORDER BY 2,1`,[days]),
 db.query(`SELECT coalesce(p.device_type,'Unavailable') AS device,count(*)::int AS accounts
 FROM authenticated_app_presence p JOIN apps a ON a.id=p.app_id
 WHERE a.enabled=true AND p.last_seen>now()-interval '90 seconds' GROUP BY 1 ORDER BY 2 DESC,1`)
 ]);
 return {days,apps:apps.rows,daily_peaks:daily.rows,launches:launches.rows,devices:devices.rows,observed_at:new Date().toISOString()};
}

// Separate opt-in, server-to-server snapshot format. No user IDs, account labels,
// employee names, or individual events may be supplied. Small groups are suppressed.
export function validateBranchSnapshot(body,now=Date.now()){
 if(!body||typeof body!=="object"||Object.keys(body).some(k=>!["app_id","branches","sampled_at"].includes(k))
 ||typeof body.app_id!=="string"||!BRANCH_APP_IDS.has(body.app_id)||!Array.isArray(body.branches)||body.branches.length>100)return null;
 let sampledAt;
 if(body.sampled_at!==undefined){
  if(typeof body.sampled_at!=="string")return null;
  const sample=Date.parse(body.sampled_at);
  if(!Number.isFinite(sample)||sample>now+10000||sample<=now-90000)return null;
  sampledAt=new Date(Math.min(sample,now)).toISOString();
 }
 const names=new Set(),branches=[];
 for(const b of body.branches){
  if(!b||typeof b!=="object"||Object.keys(b).length!==2||typeof b.branch!=="string"
    ||!/^[\p{L}\p{N} .&()'/-]{1,80}$/u.test(b.branch.trim())
    ||!Number.isSafeInteger(b.active_accounts)||b.active_accounts<0||b.active_accounts>100000)return null;
  const branch=b.branch.trim(),key=branch.toLowerCase();
  if(names.has(key))return null;names.add(key);
  branches.push({branch,active_accounts:b.active_accounts>0&&b.active_accounts<3?null:b.active_accounts});
 }
 return {app_id:body.app_id,branches,...(sampledAt?{sampled_at:sampledAt}:{})};
}
export async function saveBranchSnapshot(db,snapshot){
 // Use the source sample time so a delayed request can never overwrite a
 // newer snapshot, extend a stale report's lifetime, or reverse the UI.
 const r=await db.query(`WITH eligible AS (SELECT id FROM apps WHERE id=$1 AND enabled=true),
 saved AS (
  INSERT INTO command_branch_snapshots(app_id,branches,reported_at)
  SELECT id,$2::jsonb,COALESCE($3::timestamptz,now()) FROM eligible
  ON CONFLICT(app_id) DO UPDATE SET branches=EXCLUDED.branches,reported_at=EXCLUDED.reported_at
  WHERE command_branch_snapshots.reported_at<EXCLUDED.reported_at RETURNING app_id
 )
 SELECT EXISTS(SELECT 1 FROM eligible) AS accepted`,[snapshot.app_id,JSON.stringify(snapshot.branches),snapshot.sampled_at||null]);
 return r.rows[0]?.accepted===true;
}
function configuredPublisherKeys(){
 try{return JSON.parse(process.env.APP_PRESENCE_KEYS||"{}")||{}}catch{return {}}
}
export async function getBranchSnapshots(db,keys=configuredPublisherKeys()){
 const r=await db.query(`SELECT a.id AS app_id,a.title,s.reported_at,
 CASE WHEN s.reported_at>now()-interval '90 seconds' THEN s.branches ELSE NULL END AS branches
 FROM apps a LEFT JOIN command_branch_snapshots s ON s.app_id=a.id WHERE a.enabled=true ORDER BY a.sort_order,a.title`);
 return {apps:r.rows.map(a=>branchReportState(a,keys)),window_seconds:90,minimum_group_size:3,observed_at:new Date().toISOString()};
}
