import {readFile} from 'node:fs/promises';
const table='hasani_iam.';
export async function initIam(pool){
 await pool.query(await readFile(new URL('../migrations/0001_registry.sql',import.meta.url),'utf8'));
}
async function tx(pool,fn){
 const client=await pool.connect();
 try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result}
 catch(e){await client.query('ROLLBACK').catch(()=>{});throw e}
 finally{client.release()}
}
const log=(client,at,actor,operation,app,detail)=>client.query('INSERT INTO '+table+'audit(at,actor,operation,app,detail) VALUES($1,$2,$3,$4,$5)',[at,actor,operation,app,detail]);
const snapshots=async(client,app,source)=> {
 const {rows}=await client.query('SELECT app,source,captured_at,records FROM '+table+'snapshots WHERE ($1::text IS NULL OR app=$1) AND ($2::text IS NULL OR source=$2)',[app,source]);
 return rows.map(r=>({...r,captured_at:Number(r.captured_at)}))
};
async function save(client,app,source,rows,actor,at,summary){
 await client.query('INSERT INTO '+table+'snapshots(app,source,captured_at,records,actor) VALUES($1,$2,$3,$4::jsonb,$5) ON CONFLICT(app,source) DO UPDATE SET captured_at=excluded.captured_at,records=excluded.records,actor=excluded.actor',[app,source,at,JSON.stringify(rows),actor]);
 await log(client,at,actor,source==='live'?'live_snapshot':'audit_import',app,JSON.stringify(summary));
}
export function createStore(pool){
 return {
  async rate(email,now){const {rows}=await pool.query('INSERT INTO '+table+'login_rate(actor,window_start,attempts) VALUES($1,$2,1) ON CONFLICT(actor) DO UPDATE SET window_start=CASE WHEN login_rate.window_start<=$2-900000 THEN $2 ELSE login_rate.window_start END, attempts=CASE WHEN login_rate.window_start<=$2-900000 THEN 1 ELSE LEAST(login_rate.attempts+1,1000000) END RETURNING attempts',[email,now]);return rows[0].attempts<=8},
  async login({email,version,step,tokenHash,now,expires}){return tx(pool,async c=>{
   const {rowCount}=await c.query('INSERT INTO '+table+'mfa_replay(actor,auth_version,last_step) VALUES($1,$2,$3) ON CONFLICT(actor,auth_version) DO UPDATE SET last_step=excluded.last_step WHERE mfa_replay.last_step<excluded.last_step RETURNING actor',[email,version,step]);
   if(rowCount!==1)return false;
   await c.query('DELETE FROM '+table+'sessions WHERE expires_at<=$1 OR (actor=$2 AND auth_version<>$3)',[now,email,version]);
   await c.query('INSERT INTO '+table+'sessions(digest,actor,auth_version,expires_at) VALUES($1,$2,$3,$4)',[tokenHash,email,version,expires]);
   await c.query('INSERT INTO '+table+'access_sessions(session_ref,actor,observed_at) VALUES($1,$2,$3)',[tokenHash,email,now]);
   await log(c,now,email,'iam_mfa_login',null,'Successful IAM sign-in');
   return true;
  })},
  async stepUp(email,version,ref,step,now){return tx(pool,async c=>{
   const result=await c.query('UPDATE '+table+'mfa_replay SET last_step=$3 WHERE actor=$1 AND auth_version=$2 AND last_step<$3 AND EXISTS (SELECT 1 FROM '+table+'sessions WHERE digest=$4 AND actor=$1 AND auth_version=$2 AND expires_at>$5) RETURNING actor',[email,version,step,ref,now]);return result.rowCount===1;
  })},
  async issueManagement(hash,actor,now,action){return tx(pool,async c=>{
   await c.query('DELETE FROM '+table+'sync_tickets WHERE expires_at<=$1',[now]);
   await c.query('INSERT INTO '+table+'sync_tickets(digest,app,actor,expires_at) VALUES($1,$2,$3,$4)',[hash,'management:school',actor,now+60000]);
   await log(c,now,actor,'management_requested','school',action);
  })},
  async claimManagement(hash,now){const result=await pool.query('UPDATE '+table+'sync_tickets SET used_at=$1 WHERE digest=$2 AND app=$3 AND used_at IS NULL AND expires_at>$1 RETURNING actor',[now,hash,'management:school']);return result.rowCount===1},
  async issueSso({app='school',hash,ref,actor,version,account,binding,challenge,now}){return tx(pool,async c=>{
   await c.query('DELETE FROM '+table+'sso_codes WHERE expires_at<=$1 OR (session_ref=$2 AND binding=$3)',[now,ref,binding]);
   const result=await c.query('INSERT INTO '+table+'sso_codes(digest,session_ref,account_id,binding,challenge,expires_at) SELECT $1,s.digest,$2,$3,$4,LEAST(s.expires_at,$5::bigint+60000) FROM '+table+'sessions s WHERE s.digest=$6 AND s.actor=$7 AND s.auth_version=$8 AND s.expires_at>$5',[hash,account,binding,challenge,now,ref,actor,version]);
   if(result.rowCount!==1)return false;
   await log(c,now,actor,'sso_requested',app,'Application sign-on requested');return true;
  })},
  async exchangeSso({app='school',hash,challenge,sessionHash,actor,version,account,binding,now}){return tx(pool,async c=>{
   const {rows}=await c.query('DELETE FROM '+table+'sso_codes c USING '+table+'sessions s WHERE c.digest=$1 AND c.challenge=$2 AND c.account_id=$3 AND c.binding=$4 AND c.expires_at>$5 AND s.digest=c.session_ref AND s.actor=$6 AND s.auth_version=$7 AND s.expires_at>$5 RETURNING c.session_ref,s.expires_at',[hash,challenge,account,binding,now,actor,version]);
   if(rows.length!==1)return null;
   const expires=Number(rows[0].expires_at);
   await c.query('INSERT INTO '+table+'sso_links(session_hash,session_ref,account_id,binding,expires_at) VALUES($1,$2,$3,$4,$5)',[sessionHash,rows[0].session_ref,account,binding,expires]);
   await log(c,now,actor,'sso_exchanged',app,'Application SSO grant redeemed');return expires;
  })},
  async checkSso({sessionHash,actor,version,account,binding,now}){
   const {rowCount}=await pool.query('SELECT 1 FROM '+table+'sso_links l JOIN '+table+'sessions s ON s.digest=l.session_ref WHERE l.session_hash=$1 AND l.account_id=$2 AND l.binding=$3 AND l.expires_at>$4 AND s.expires_at>$4 AND s.actor=$5 AND s.auth_version=$6',[sessionHash,account,binding,now,actor,version]);
   return rowCount===1;
  },
  async session(hash,email,version,now){const {rowCount}=await pool.query('SELECT 1 FROM '+table+'sessions WHERE digest=$1 AND actor=$2 AND auth_version=$3 AND expires_at>$4',[hash,email,version,now]);return rowCount===1},
  async logout(hash,actor,now){return tx(pool,async c=>{await c.query('DELETE FROM '+table+'sessions WHERE digest=$1',[hash]);await log(c,now,actor,'iam_logout',null,'Session revoked')})},
  snapshots:(app=null,source=null)=>snapshots(pool,app,source),
  log:(actor,op,app,detail)=>log(pool,Date.now(),actor,op,app,detail),
  import:(app,rows,actor,at,summary)=>tx(pool,c=>save(c,app,'imported',rows,actor,at,summary)),
  async ticket(hash,app,actor,now){return tx(pool,async c=>{
   // One serialized ticket issuer per app, across instances.
   await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',['hasani_iam:'+app]);
   await c.query('DELETE FROM '+table+'sync_tickets WHERE expires_at<=$1 OR (app=$2 AND actor=$3)',[now,app,actor]);
   await c.query('INSERT INTO '+table+'sync_tickets(digest,app,actor,expires_at) VALUES($1,$2,$3,$4)',[hash,app,actor,now+300000]);
   await log(c,now,actor,'sync_ticket_created',app,'5 minute validity');
  })},
  async ingest(hash,app,rows,now,summary){return tx(pool,async c=>{
   const {rows:claimed}=await c.query('UPDATE '+table+'sync_tickets SET used_at=$1 WHERE digest=$2 AND app=$3 AND used_at IS NULL AND expires_at>$1 RETURNING actor',[now,hash,app]);
   if(!claimed.length)return false;
   await save(c,app,'live',rows,claimed[0].actor,now,summary);return true;
  })},
  async audit(){
   const [e,s]=await Promise.all([pool.query('SELECT at,actor,operation,app,detail FROM '+table+'audit ORDER BY id DESC LIMIT 500'),pool.query('SELECT actor,observed_at FROM '+table+'access_sessions ORDER BY observed_at DESC LIMIT 200')]);
   return {events:e.rows.map(r=>({...r,at:Number(r.at)})),sessions:s.rows.map(r=>({...r,observed_at:Number(r.observed_at)}))};
  }
 };
}
