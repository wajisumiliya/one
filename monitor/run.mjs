import { readFile, writeFile, appendFile, mkdir } from 'node:fs/promises';
import { runChecks, publish, label } from './checks.mjs';
import { transition } from './incidents.mjs';

const statePath='.monitor-state/state.json';
const report=await runChecks();
const failed=report.checks.filter(c=>c.state==='fail');
let old={open:[]};
try{old=JSON.parse(await readFile(statePath,'utf8'))}catch{}
const {opened,recovered,open,history}=transition(old,report.checks,report.checked_at);
report.incidents=history;
const telegram=process.env.TELEGRAM_BOT_TOKEN,chat=process.env.TELEGRAM_CHAT_ID;
let deliveryFailed=false;
if(telegram&&chat&&(opened.length||recovered.length)){
 try{
  const msg=['Hasani One monitoring',...opened.map(k=>'ISSUE: '+label(k)),...recovered.map(k=>'RECOVERED: '+label(k)),'See GitHub Actions / Super Admin for details.'].join('\n');
  const r=await fetch('https://api.telegram.org/bot'+telegram+'/sendMessage',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chat,text:msg}),signal:AbortSignal.timeout(12000)});
  if(!r.ok||!(await r.json()).ok)throw Error('delivery');
 }catch{deliveryFailed=true;console.error('Telegram delivery failed; transitions will retry.')}
}
await mkdir('.monitor-state',{recursive:true});
await writeFile(statePath,JSON.stringify(deliveryFailed?old:{open,history}));
await writeFile('monitor-report.json',JSON.stringify(report,null,2));
let publishFailed=false;
try{if(!await publish(report))console.log('Dashboard upload skipped: monitor key not configured.')}catch{publishFailed=true;console.error('Dashboard upload failed.')}
const counts=['pass','fail','warning','skipped'].map(s=>s+': '+report.checks.filter(c=>c.state===s).length).join(' | ');
console.log(counts);
if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,'## Hasani One automated checks\n\n'+counts+'\n\nIncidents opened: '+opened.length+' · recovered: '+recovered.length+'\n\nOnly fixed check identifiers and statuses are retained. See Super Admin for details.\n');
if(failed.length||deliveryFailed||publishFailed)process.exitCode=1;
