import { createHash, timingSafeEqual } from 'node:crypto';

export const APP_NAMES = ['PO Tracker','School Purchase','Quotation','Order System','Uniform Tracker','Company Asset System','Fleet Care','Hasani Books Payroll'];
// Canonical launch URLs verified against the live workspace catalogue.
export const APP_PATHS = Object.freeze(['/po','/school/','/quotation/','/order','/uniform','/assets','/fleet/','/payroll']);
export const APP_IDS = APP_NAMES.map((_,i)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'));
export const BRANCH_ONLY = new Set([0,1,3,4,7]);
export const CHECK_KEYS = new Set([...APP_PATHS.flatMap((_,i)=>['route','security','auth','branch'].map(kind=>kind+'-'+(i+1))), 'api-health','api-public','api-command','api-presence','api-auth-guard','api-branch']);
export const STATES = new Set(['pass','fail','warning','skipped']);
export const REASONS = new Set(['ok','http','timeout','unexpected','redirect','missing-header','headers-hsts','headers-nosniff','headers-csp','headers-hsts-nosniff','headers-hsts-csp','headers-nosniff-csp','headers-hsts-nosniff-csp','no-credential','unsupported','expired','awaiting','not-configured','not-applicable','unavailable','invalid-response','stale']);
export const REPORT_MAX_AGE = 45*60*1000;

export function monitorAuthorized(header,key){
 return typeof key==='string' && key.length>=32 && typeof header==='string' && timingSafeEqual(createHash('sha256').update(header).digest(),createHash('sha256').update('Bearer '+key).digest());
}
export function validateReport(body,now=Date.now()){
 if(!body||Object.keys(body).sort().join(',')!=='checked_at,checks,incidents,run_id'||typeof body.checked_at!=='string'||typeof body.run_id!=='string'||!/^\d{1,20}$/.test(body.run_id)||!Array.isArray(body.checks)||body.checks.length!==CHECK_KEYS.size)return null;
 const time=Date.parse(body.checked_at);
 if(!Number.isFinite(time)||time>now+60000||time<now-REPORT_MAX_AGE)return null;
 if(!Array.isArray(body.incidents)||body.incidents.length>50)return null;
 const incidents=[];
 for(const e of body.incidents){
  if(!e||Object.keys(e).sort().join(',')!=='at,event,key'||!CHECK_KEYS.has(e.key)||!['opened','recovered'].includes(e.event)||typeof e.at!=='string'||!Number.isFinite(Date.parse(e.at))||Date.parse(e.at)>now+60000)return null;
  incidents.push({key:e.key,event:e.event,at:new Date(e.at).toISOString()});
 }
 const seen=new Set(),checks=[];
 for(const row of body.checks){
  if(!row||Object.keys(row).sort().join(',')!=='code,key,ms,reason,state'||!CHECK_KEYS.has(row.key)||seen.has(row.key)||!STATES.has(row.state)||!REASONS.has(row.reason)||!Number.isInteger(row.ms)||row.ms<0||row.ms>120000||!(row.code===null||Number.isInteger(row.code)&&row.code>=100&&row.code<=599))return null;
  seen.add(row.key);checks.push({...row});
 }
 return {checked_at:new Date(time).toISOString(),run_id:body.run_id,checks,incidents};
}
export function createReportStore(){
 let report=null;
 return {
  accept(body,now=Date.now()){
   const next=validateReport(body,now);
   if(!next||report&&Date.parse(next.checked_at)<=Date.parse(report.checked_at))return false;
   report=next;return true;
  },
  read(now=Date.now()){
   return {status:!report?'awaiting':now-Date.parse(report.checked_at)>REPORT_MAX_AGE?'stale':'fresh',report};
  }
 };
}
