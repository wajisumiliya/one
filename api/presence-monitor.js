// Store only approved identity fields, never credentials or raw user agents.
const DEVICES = new Set(["Android","iPhone","iPad","Windows","macOS","Linux","Native app (OS unknown)","Other"]);
export function cleanLabel(value) {
 if(typeof value!=="string")return null;
 const label=value.replace(/[\u0000-\u001f\u007f]/g,"").trim();
 if(!label||label.length>256||/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(label)||/^[\w-]{40,}$/.test(label)||/^Bearer\s/i.test(label)||/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(label))return null;
 return label;
}
export function orderAccountLabel(email) {
 if(typeof email!=="string")return null;
 return email.toLowerCase().endsWith("@hb-order.internal")?email.slice(0,-"@hb-order.internal".length):email;
}
export function deviceType(value) {return DEVICES.has(value)?value:null;}
export function browserDevice(ua) {
 if(typeof ua!=="string")return null;
 if(/Android/i.test(ua))return "Android";
 if(/iPhone|iPod/i.test(ua))return "iPhone";
 if(/iPad/i.test(ua))return "iPad";
 if(/Windows/i.test(ua))return "Windows";
 if(/Macintosh|Mac OS X/i.test(ua))return "macOS";
 if(/Linux/i.test(ua))return "Linux";
 if(/Dart\//i.test(ua))return "Native app (OS unknown)";
 return null;
}
export async function recordPresence(pool,appId,userKey,{account=null,name=null,device=null}={}) {
 await pool.query(`INSERT INTO authenticated_app_presence(app_id,user_key,last_seen,active_since,account_label,display_name,device_type)
 SELECT id,$2,now(),now(),$3,$4,$5 FROM apps WHERE id=$1 AND enabled=true
 ON CONFLICT(app_id,user_key) DO UPDATE SET
 active_since=CASE WHEN authenticated_app_presence.last_seen<=now()-interval '90 seconds' THEN now() ELSE COALESCE(authenticated_app_presence.active_since,now()) END,
 last_seen=now(),
 account_label=COALESCE(EXCLUDED.account_label,CASE WHEN authenticated_app_presence.last_seen>now()-interval '24 hours' THEN authenticated_app_presence.account_label END),
 display_name=COALESCE(EXCLUDED.display_name,CASE WHEN authenticated_app_presence.last_seen>now()-interval '24 hours' THEN authenticated_app_presence.display_name END),
 device_type=COALESCE(EXCLUDED.device_type,CASE WHEN authenticated_app_presence.last_seen>now()-interval '90 seconds' THEN authenticated_app_presence.device_type END)`,
 [appId,userKey,cleanLabel(account),cleanLabel(name),deviceType(device)]);
}
// Retain anonymous last activity for the dashboard; clear identifying data
// after 24 hours of inactivity. The monitor query independently enforces the window.
export function purgePresenceDetails(pool) {
 return pool.query("UPDATE authenticated_app_presence SET account_label=NULL,display_name=NULL,device_type=NULL,active_since=NULL WHERE last_seen<=now()-interval '24 hours' AND (account_label IS NOT NULL OR display_name IS NOT NULL OR device_type IS NOT NULL OR active_since IS NOT NULL)");
}
