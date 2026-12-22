const $=id=>document.getElementById(id);
let data=null,rows=[],current='workspace',presence={apps:[]},registryRequest=0;
const displayTime=t=>t?new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kuala_Lumpur'}).format(new Date(t)):'—';
const status=(text,kind='')=>{const el=document.createElement('span');el.className='badge '+kind;el.textContent=text;return el};
const el=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;if(cls)e.className=cls;return e};
const btn=(name,handler)=>{const b=el('button',name,'secondary');b.addEventListener('click',handler);return b};
const link=(name,url)=>{const a=el('a',name,'secondary');a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
function message(t){$('message').textContent=t}
async function api(path,body){const r=await fetch("/iam"+path,{credentials:'same-origin',cache:'no-store',redirect:'error',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});if(r.status===401){location.replace('/iam/');throw Error('Session expired')}const j=await r.json();if(!r.ok)throw Error(j.error||'Request failed');return j}
function appendRow(body,values){const tr=el('tr');for(const v of values){const td=el('td');if(v instanceof Node)td.append(v);else td.textContent=v??'—';tr.append(td)}body.append(tr)}
function empty(body,cols,desc){const tr=el('tr'),td=el('td',desc,'empty');td.colSpan=cols;tr.append(td);body.append(tr)}
function appName(id){return data?.apps.find(a=>a.id===id)?.name||id||'—'}
const launchHref=(app,mode)=>'/iam/launch/'+encodeURIComponent(app.id)+'/'+mode;
const nativeLaunch=app=>link('Open application ↗',launchHref(app,'native'));
function registryFor(app){$('application').value=app.id;select('registry')}
function manageFor(app){
 select('overview');
 const card=$('management-card-'+app.id);
 if(card){card.focus({preventScroll:true});card.scrollIntoView({block:'nearest'})}
}
const appDescriptions={
 school:'School purchasing',po:'Purchase orders and receiving',order:'Branch ordering',
 uniform:'Uniform stock and sales',quotation:'Quotations and lookup',fleet:'Vehicle and maintenance records',
 assets:'Company asset records',payroll:'Payroll and attendance'
};
function renderWorkspace(){
 const apps=data.apps;
 $('workspace-count').textContent=apps.length+' applications · '+apps.filter(a=>a.sso).length+' SSO pilots configured';
 $('workspace-cards').replaceChildren(...apps.map(app=>{
  const card=el('article',undefined,'workspace-app'),top=el('div',undefined,'workspace-app-top');
  const mark=el('div',undefined,'app-mark mark-'+app.id);mark.setAttribute('aria-hidden','true');
  const codes={school:'SP',po:'PO',order:'OR',uniform:'UT',quotation:'QT',fleet:'FC',assets:'AS',payroll:'PR'};
  mark.textContent=codes[app.id]||'APP';
  const heading=el('div',undefined,'workspace-app-heading'),title=el('h3',app.name);
  heading.append(title,el('p',appDescriptions[app.id]||'Application','muted'));top.append(mark,heading);
  const availability=el('div',undefined,'workspace-app-state');
  availability.append(status(app.sso?'SSO pilot configured':app.ssoStatus==='Pilot disabled'?'SSO pilot disabled':'Native sign-in',app.sso?'stale':''));
  availability.append(el('p',app.sso?'SSO requires live verification; native login remains available.':'Uses the existing application sign-in and permissions.','muted'));
  const buttons=el('div',undefined,'workspace-actions');
  if(app.sso){const sso=link('Single sign-on ↗',launchHref(app,'sso'));sso.className='primary';buttons.append(sso)}
  const native=nativeLaunch(app);if(!app.sso)native.className='primary';buttons.append(native);
  const supported=app.management?.directActions?.length>0;
  const tools=el('div',undefined,'workspace-tools');
  tools.append(btn('Account registry',()=>registryFor(app)),btn(supported?'Manage accounts':'Management status',()=>manageFor(app)));
  card.append(top,availability,buttons,tools);return card;
 }));
}
function renderOverview(){
 const a=data.apps,totals=[['Applications',a.length],['Registered accounts',a.reduce((n,x)=>n+x.total,0)],['Administrators',a.reduce((n,x)=>n+x.admins,0)],['Active accounts',a.reduce((n,x)=>n+x.active,0)],['Inactive accounts',a.reduce((n,x)=>n+x.inactive,0)]];
 $('metrics').replaceChildren(...totals.map(([label,value])=>{const box=el('div',undefined,'metric');box.append(el('small',label),el('strong',value));return box}));
 const imported=a.flatMap(x=>x.sources.filter(y=>y.source==='imported')),liveSources=a.flatMap(x=>x.sources.filter(y=>y.source==='live')),fresh=liveSources.filter(x=>Date.now()-x.captured_at<=86400000);
 const coverage=[['Imported identities',imported.reduce((n,x)=>n+x.total,0)],['Imported applications',imported.length+' / '+a.length],['Synced identities',liveSources.length?liveSources.reduce((n,x)=>n+x.total,0):'—'],['Fresh live applications',fresh.length+' / '+a.length],['Stale snapshots',liveSources.length-fresh.length]];
 $('coverage').replaceChildren(...coverage.map(([label,value])=>{const box=el('div',undefined,'metric');box.append(el('small',label),el('strong',value));return box}));
 $('apps').replaceChildren();for(const app of a){
  const name=el('div');name.append(el('strong',app.name),el('small',app.reason),el('small','SSO: '+app.ssoStatus));
  const actual=app.sources.find(x=>x.source==='live'),live=el('div'),imported=app.sources.find(x=>x.source==='imported'),historical=el('div');
  if(imported)historical.append(el('strong',imported.total+' / '+app.total),el('small',displayTime(imported.captured_at)));else historical.append(status('Not imported'));
  if(actual){const stale=Date.now()-actual.captured_at>86400000;live.append(status(stale?'Stale snapshot':'Live snapshot',stale?'stale':'live'),el('small',actual.total+' accounts · '+actual.admins+' admins'),el('small',actual.active+' active / '+actual.inactive+' inactive · '+displayTime(actual.captured_at)))}
  else live.append(status(app.configured?'Awaiting sync':'Not verified'));
  const p=presence.apps.find(x=>x.app===app.id),online=p?.online??'—';
  const actions=el('div');actions.append(nativeLaunch(app),btn('Registry',()=>registryFor(app)));if(app.sso)actions.prepend(link('Single sign-on ↗',launchHref(app,'sso')));if(app.configured)actions.append(btn('Sync roster',()=>void sync(app)));
  appendRow($('apps'),[name,app.total,app.admins,app.active+' / '+app.inactive,historical,live,online,actions]);
 }
 const labels={create:'Create users',edit:'Edit users','reset-password':'Reset password',activate:'Activate',deactivate:'Deactivate',role:'Change role',branch:'Branch access','revoke-session':'Revoke sessions'};
 $('capabilities').replaceChildren(...a.map(app=>{
  const card=el('article',undefined,'management-card'),heading=el('div',undefined,'management-head');card.id='management-card-'+app.id;card.tabIndex=-1;
  heading.append(el('strong',app.name),status(app.management?.directConfigured?'Connection check required':app.management?.sourceReview==='unverified'?'Source unverified':'Direct connector pending','stale'));
  card.append(heading,el('small',app.management?.role||'Not verified','management-role'),el('p',app.id==='school'?'Direct management of branch staff only. Existing administrator accounts and role changes are protected.':app.id==='po'?'Creates branch staff with one active branch and View PO / Scan permissions. Existing-account updates remain protected.':app.management?.scope||'No verified source handler.','muted'));
  const options=el('div',undefined,'management-operations');
  for(const [action,label] of Object.entries(labels)){
   const support=app.management?.directActions?.includes(action)===true;
   const item=support?btn(label,()=>void openManagement(app,action)):el('button',label+' · Locked','secondary');
   if(!support)item.disabled=true;
   item.title=support?'Perform in IAM with fresh MFA':'Direct connector unavailable or operation not approved';
   options.append(item);
  }
  card.append(options);return card;
 }));

}
let managementAction=null,managementApp=null,managementAccounts=[],managementBusy=false,managementGeneration=0,managementReady=false;
const managementFields=$('management-fields');
function managementInput(label,id,type='text'){
 const l=el('label',label),i=el('input');i.id=id;i.type=type;i.required=true;i.maxLength=type==='password'?72:254;
 if(type==='password'){i.minLength=8;i.autocomplete='new-password'}l.append(i);managementFields.append(l);return i;
}
function managementSelect(label,id,items){
 const l=el('label',label),i=el('select');i.id=id;i.required=true;for(const [value,name] of items){const o=el('option',name);o.value=value;i.append(o)}l.append(i);managementFields.append(l);return i;
}
const nativeSource=()=>({username:$('source-username').value,password:$('source-password').value});
function managementRequest(payload,code='',source){
 return managementApp.management.nativeSignIn?api('/api/management/'+managementApp.id,{app:managementApp.id,payload,code,source}):api('/api/management/execute',{app:managementApp.id,payload,code});
}
async function loadManagement(app,action,generation,source){
 $('management-status').textContent='Checking source authorization…';
 try{
  const r=await managementRequest({action:'list'},'',source);
  if(generation!==managementGeneration||!$('management-dialog').open)return;
  managementAccounts=r.accounts;
  let account;
  if(action!=='create'){
   if(!r.accounts.length)throw Error('No eligible accounts.');
   account=managementSelect(app.id==='school'?'Staff account':'Administrator account','management-user',r.accounts.map(x=>[x.id,x.full_name+' · '+x.email]));
  }
  if(app.id==='payroll'&&action==='create')managementInput('New account username','management-username');
  if(action==='create'||action==='edit'){const name=managementInput('Full name','management-name'),email=managementInput('Email','management-email','email');if(account){const fill=()=>{const x=managementAccounts.find(x=>x.id===account.value);name.value=x?.full_name||'';email.value=x?.email||''};account.addEventListener('change',fill);fill()}}
  if((app.id==='school'||app.id==='po')&&(action==='create'||action==='branch')){
   if(!r.branches.length)throw Error('No active branches available.');
   managementSelect('Active branch','management-branch',r.branches.map(x=>[x.id,x.name]));
  }
  if(action==='create'||action==='reset-password'){const p=managementInput('New password','management-password','password');if(app.id==='payroll')p.minLength=16;}
  managementReady=true;$('management-submit').disabled=false;
  $('management-status').textContent=app.management.nativeSignIn?'Source verified. Re-enter your source administrator password and a fresh IAM code to confirm.':'Source connection verified. Enter a fresh IAM code to confirm.';
 }catch(e){if(generation===managementGeneration&&$('management-dialog').open)$('management-status').textContent=e.message}
}
async function openManagement(app,action){
 if(managementBusy||$('management-dialog').open)return;
 const generation=++managementGeneration;
 managementApp=app;managementAction=action;managementReady=false;managementFields.replaceChildren();$('management-code').value='';
 $('management-title').textContent=app.name+' · '+action.replaceAll('-',' ');$('management-submit').disabled=true;$('management-dialog').showModal();
 if(app.management.nativeSignIn){
  const u=managementInput(app.id==='po'?'PO Tracker HQ administrator email':'Payroll Super Admin username','source-username',app.id==='po'?'email':'text');u.autocomplete='username';
  const p=managementInput('Source administrator password','source-password','password');p.minLength=1;p.maxLength=512;p.autocomplete='current-password';
  const check=btn('Verify source account',async()=>{
   if(!u.reportValidity()||!p.reportValidity()||check.disabled)return;
   const source=nativeSource();p.value='';check.disabled=true;
   await loadManagement(app,action,generation,source);
   if(generation===managementGeneration&&!managementReady)check.disabled=false;
  });check.type='button';managementFields.append(check);
  $('management-status').textContent='Sign in directly here with your existing '+app.name+' administrator account. Credentials are not stored.';
 }else await loadManagement(app,action,generation);
}
$('management-close').addEventListener('click',()=>{if(!managementBusy)$('management-dialog').close()});
$('management-dialog').addEventListener('cancel',e=>{if(managementBusy)e.preventDefault()});
$('management-dialog').addEventListener('close',()=>{managementGeneration++;managementReady=false;managementFields.replaceChildren();$('management-code').value='';managementAccounts=[]});
$('management-form').addEventListener('submit',async e=>{
 e.preventDefault();if(managementBusy||!managementReady||$('management-submit').disabled)return;
 managementBusy=true;managementReady=false;$('management-submit').disabled=true;$('management-close').disabled=true;
 const payload={action:managementAction};for(const [k,id] of Object.entries({username:'management-username',user_id:'management-user',full_name:'management-name',email:'management-email',branch_id:'management-branch',password:'management-password'})){if($(id))payload[k]=$(id).value}
 const source=managementApp.management.nativeSignIn?nativeSource():undefined;
 const code=$('management-code').value;$('management-code').value='';if($('management-password'))$('management-password').value='';if($('source-password'))$('source-password').value='';
 try{await managementRequest(payload,code,source);$('management-dialog').close();message('Source account change completed. Live roster requires its normal refresh.');}
 catch(e){$('management-status').textContent=e.message+' Close and reopen to refresh before another attempt.'}
 finally{managementBusy=false;$('management-close').disabled=false}
});
async function sync(app){try{const result=await api('/api/ticket',{app:app.id});$('sync-code').value=result.ticket;$('sync-text').textContent=app.name+' · read-only, source administrator authorization required.';$('open-app').href=launchHref(app,'native');$('sync-dialog').showModal()}catch(e){message(e.message)}}
$('copy-code').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('sync-code').value);message('Sync code copied; do not share it.')}catch{message('Select and copy the code manually.')}});
$('sync-dialog').addEventListener('close',()=>{$('sync-code').value='';void refresh()});
function options(select,items){const value=select.value;select.replaceChildren(...items.map(([id,label])=>{const o=el('option',label);o.value=id;return o}));if(items.some(x=>x[0]===value))select.value=value}
async function refresh(){try{message('Refreshing IAM registry…');data=await api('/api/dashboard');$('identity').textContent=data.identity;options($('application'),[['','All applications'],...data.apps.map(a=>[a.id,a.name])]);options($('import-app'),data.apps.map(a=>[a.id,a.name]));renderWorkspace();renderOverview();presence=await api('/api/presence');renderOverview();if(current==='registry')await loadRegistry();if(current==='audit')await audit();message('Registry refreshed · '+displayTime(Date.now()))}catch(e){message(e.message)}}
async function loadRegistry(){const request=++registryRequest;try{rows=[];renderRegistry();const source=$('source').value,app=$('application').value;const result=await api('/api/registry?source='+encodeURIComponent(source)+'&app='+encodeURIComponent(app));if(request!==registryRequest)return;rows=result.rows;options($('role'),[['','All roles'],...[...new Set(rows.map(r=>r.role))].sort().map(r=>[r,r])]);$('download').href='/iam/api/export.xlsx?source='+encodeURIComponent(source)+'&app='+encodeURIComponent(app);renderRegistry()}catch(e){message(e.message)}}
function renderRegistry(){const q=$('search').value.toLowerCase(),role=$('role').value,st=$('status').value;const filtered=rows.filter(r=>(!role||r.role===role)&&(!st||st===(r.active===null?'unknown':r.active?'active':'inactive'))&&[r.username,r.name,r.branch].some(v=>v.toLowerCase().includes(q)));$('accounts').replaceChildren();$('registry-summary').textContent=filtered.length+' displayed of '+rows.length+' '+($('source').value==='live'?'live snapshot':'imported')+' records. Missing names and counts are not treated as verified accounts.';if(!filtered.length)empty($('accounts'),7,'No records for this source and filter.');const grouped=new Map();for(const r of filtered){for(const b of new Set((r.branch||'Unassigned / unknown').split(';').map(x=>x.trim()).filter(Boolean))){const k=r.application+'\x1f'+b;if(!grouped.has(k))grouped.set(k,{app:r.application,branch:b,total:0,active:0,inactive:0,unknown:0});const g=grouped.get(k);g.total++;g[r.active===null?'unknown':r.active?'active':'inactive']++}}$('branch-counts').replaceChildren();if(!grouped.size)empty($('branch-counts'),6,'No branch assignments in selected records.');for(const g of grouped.values())appendRow($('branch-counts'),[appName(g.app),g.branch,g.total,g.active,g.inactive,g.unknown]);for(const r of filtered)appendRow($('accounts'),[appName(r.application),r.username||'Unverified',r.name||'—',r.role,r.branch||'—',status(r.active===null?'Unknown':r.active?'Active':'Inactive',r.active?'live':''),displayTime(r.observed_at)])}
async function audit(){try{const a=await api('/api/audit');$('events').replaceChildren();$('sessions').replaceChildren();if(!a.events.length)empty($('events'),5,'No registry events yet.');for(const r of a.events)appendRow($('events'),[displayTime(r.at),r.actor,r.operation,appName(r.app),r.detail]);for(const r of a.sessions)appendRow($('sessions'),[displayTime(r.observed_at),r.actor])}catch(e){message(e.message)}}
function select(tab){current=tab;for(const v of document.querySelectorAll('.view'))v.hidden=v.id!==tab;for(const b of document.querySelectorAll('[data-tab]')){if(b.dataset.tab===tab)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}if(tab==='registry')void loadRegistry();if(tab==='audit')void audit()}
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>select(b.dataset.tab));
for(const id of ['application','source'])$(id).addEventListener('change',loadRegistry);
for(const id of ['search','status','role'])$(id).addEventListener('input',renderRegistry);
$('refresh').addEventListener('click',refresh);
for(const id of ['print','print-registry'])$(id).addEventListener('click',async()=>{try{await api('/api/report',{});window.print()}catch(e){message(e.message)}});
$('import').addEventListener('click',async()=>{try{const f=$('import-file').files[0];if(!f||f.size>1000000)throw Error('Choose a JSON file under 1 MB.');const accounts=JSON.parse(await f.text()),app=$('import-app').value;if(!confirm('Replace the imported snapshot for '+appName(app)+'? Live data will not change.'))return;await api('/api/import',{app,accounts});$('import-file').value='';message('Imported audit snapshot saved.');await refresh()}catch(e){message(e.message)}});
void refresh();

$('logout').addEventListener('click',async()=>{try{await api('/api/logout',{});location.replace('/iam/')}catch(e){message(e.message)}});

// Display-only clock, independent of registry and session operations.
const workspaceTimeFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const workspaceDateFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',weekday:'short',day:'2-digit',month:'short',year:'numeric'});
function updateWorkspaceClock(){const now=new Date(),clock=$('workspace-time');if(clock){clock.textContent=workspaceTimeFormat.format(now);clock.dateTime=now.toISOString();$('workspace-date').textContent=workspaceDateFormat.format(now)}}
updateWorkspaceClock();setInterval(updateWorkspaceClock,1000);
