// Same-session views: no token persistence, no account names in analytics or TV.
window.createCommandCentre=function(options){
 "use strict";
 var $=function(id){return document.getElementById(id)},view="live",timer=null,generation=0,controller=null;
 var labels={reachable:"Reachable",protected:"Protected",slow:"Slow",redirect:"Redirect issue",checking:"First failure",down:"Unavailable",unknown:"Not checked"};
 function clear(el){el.textContent=""}
 function node(tag,value,cls){var e=document.createElement(tag);if(value!==undefined)e.textContent=String(value);if(cls)e.className=cls;return e}
 function addRow(tbody,values){var row=node("tr");values.forEach(function(v){var c=node("td");if(v&&v.nodeType)c.appendChild(v);else c.textContent=v===null||v===undefined?"—":String(v);row.appendChild(c)});tbody.appendChild(row)}
 function pill(status){return node("span",labels[status]||status,"command-pill "+status)}
 function bar(target,items){clear(target);if(!items.length){target.appendChild(node("p","No data recorded yet.","command-empty"));return}var max=Math.max(1,...items.map(function(i){return i.value}));items.forEach(function(i){var row=node("div",undefined,"command-bar-row"),track=node("div",undefined,"command-bar"),fill=node("span");fill.style.width=(i.value/max*100)+"%";track.appendChild(fill);row.append(node("span",i.label),track,node("strong",i.value));target.appendChild(row)})}
 function updateView(next){
  view=next;generation++;clearTimeout(timer);if(controller)controller.abort();controller=null;
  document.querySelectorAll("[data-command-tab]").forEach(function(b){b.setAttribute("aria-selected",String(b.dataset.commandTab===next))});
  document.querySelectorAll("[data-command-view]").forEach(function(p){p.hidden=p.dataset.commandView!==next});
  if(next==="live")return;
  if(next==="controls")return;
  refresh();
 }
 function clearData(){
  clearTimeout(timer);generation++;if(controller)controller.abort();controller=null;
  ["cmd-health-rows","cmd-alerts","cmd-incidents","cmd-launch-bars","cmd-device-bars","cmd-analytics-rows","cmd-trend-bars","cmd-branch-rows"].forEach(function(id){clear($(id))});
  ["cmd-ready","cmd-warning","cmd-database","cmd-certificate","cmd-launch-count","cmd-device-count","cmd-sampled-apps","cmd-days-sampled"].forEach(function(id){$(id).textContent="—"});
  ["cmd-health-status","cmd-analytics-status","cmd-branches-status"].forEach(function(id){$(id).textContent=""});
 }
 function renderHealth(data){
  var rows=data.apps||[];var ready=rows.filter(function(r){return ["reachable","protected","slow"].includes(r.health)}).length;
  $("cmd-ready").textContent=ready+" / "+rows.length;
  $("cmd-warning").textContent=(data.alerts||[]).length;
  $("cmd-database").textContent=Number.isFinite(data.database_ms)?data.database_ms+" ms":"—";
  var expiry=rows.map(function(r){return Date.parse(r.cert_expires_at)}).filter(Number.isFinite).sort(function(a,b){return a-b})[0];
  $("cmd-certificate").textContent=expiry?Math.max(0,Math.floor((expiry-Date.now())/86400000))+" days":"—";
  var list=$("cmd-health-rows");clear(list);
  rows.forEach(function(r){
   var availability=r.samples_24h?Math.round(r.reachable_24h/r.samples_24h*100)+"% ("+r.samples_24h+" checks)":"—";
   addRow(list,[r.title,pill(r.health),r.status_code,r.response_ms==null?"—":r.response_ms+" ms",availability,r.checked_at?options.date(r.checked_at)+" MYT":"—"]);
  });
  var alerts=$("cmd-alerts");clear(alerts);
  if(!data.alerts?.length)alerts.appendChild(node("p","No current service alerts.","command-empty"));
  (data.alerts||[]).forEach(function(a){var row=node("div",undefined,"command-alert"),message=node("div");message.append(node("strong",a.title),node("p",a.type==="certificate"?"Certificate expiry in "+a.days+" days.":({down:"Two consecutive checks failed.",checking:"One check failed; next check will confirm.",slow:"Response exceeded 1.5 seconds.",redirect:"Unexpected application redirect.",unknown:"No fresh check available."}[a.type]||a.type)));row.append(node("span",a.level==="critical"?"CRITICAL":"NOTICE","command-pill "+(a.level==="critical"?"down":"slow")),message);alerts.appendChild(row)});
  var incidents=$("cmd-incidents");clear(incidents);
  if(!data.incidents?.length)incidents.appendChild(node("p","No confirmed outages recorded since incident monitoring was enabled.","command-empty"));
  (data.incidents||[]).forEach(function(i){
   var row=node("div",undefined,"command-alert"),message=node("div");
   message.append(node("strong",i.title),node("p","Detected "+options.date(i.detected_at)+" MYT · "+(i.recovered_at?"Recovered "+options.date(i.recovered_at)+" MYT":"Awaiting successful check")));
   row.append(node("span",i.recovered_at?"RECOVERED":"OPEN","command-pill "+(i.recovered_at?"reachable":"down")),message);incidents.appendChild(row);
  });
 }
 function renderAnalytics(data){
  var peaks=data.daily_peaks||[],launches=data.launches||[],devices=data.devices||[],apps=data.apps||[];
  $("cmd-launch-count").textContent=launches.reduce(function(n,r){return n+r.launches},0);
  $("cmd-device-count").textContent=devices.reduce(function(n,r){return n+r.accounts},0);
  $("cmd-sampled-apps").textContent=new Set(peaks.map(function(r){return r.app_id})).size+" / "+apps.length;
  $("cmd-days-sampled").textContent=new Set(peaks.map(function(r){return r.day})).size+" / "+data.days;
  var rows=apps.map(function(a){var p=peaks.filter(function(r){return r.app_id===a.id});return {title:a.title,launches:launches.filter(function(r){return r.app_id===a.id}).reduce(function(n,r){return n+r.launches},0),peak:p.length?Math.max(...p.map(function(r){return r.peak_accounts})):null,samples:p.reduce(function(n,r){return n+r.sample_count},0)}});
  bar($("cmd-launch-bars"),rows.slice().sort(function(a,b){return b.launches-a.launches}).map(function(r){return {label:r.title,value:r.launches}}));
  bar($("cmd-device-bars"),devices.map(function(r){return {label:r.device,value:r.accounts}}));
  var days=Object.create(null);launches.forEach(function(r){days[r.day]=(days[r.day]||0)+r.launches});bar($("cmd-trend-bars"),Object.keys(days).sort().map(function(d){return {label:d,value:days[d]}}));
  clear($("cmd-analytics-rows"));rows.forEach(function(r){addRow($("cmd-analytics-rows"),[r.title,r.launches,r.peak,r.samples])});
 }
 function renderBranches(data){
  var body=$("cmd-branch-rows");clear(body);
  (data.apps||[]).forEach(function(a){
   var state=a.branch_status||(a.branch_supported===false?"unavailable":Array.isArray(a.branches)?"fresh":a.reported_at?"stale":"awaiting");
   if(state!=="fresh"||!Array.isArray(a.branches)){
    var status={unavailable:"Branch reporting unavailable",not_configured:"Publisher not configured",stale:"Report expired",awaiting:"Awaiting report"}[state]||"Branch reporting unavailable";
    var reason=a.branch_reason||"—";
    if(a.reported_at&&state!=="fresh")reason=(reason==="—"?"":reason+" · ")+"Last report "+options.date(a.reported_at)+" MYT";
    addRow(body,[a.title,reason,"—",pill(status)]);return;
   }
   if(!a.branches.length){addRow(body,[a.title,"No reporting branch assigned","—",options.date(a.reported_at)+" MYT"]);return}
   a.branches.forEach(function(b){addRow(body,[a.title,b.branch,b.active_accounts===null?"Fewer than 3":b.active_accounts,options.date(a.reported_at)+" MYT"])});
  });
 }
 async function refresh(){
  if(!options.getToken()||view==="live"||view==="controls")return;
  var requested=view,rev=++generation;clearTimeout(timer);if(controller)controller.abort();controller=typeof AbortController!=="undefined"?new AbortController():null;
  var status=$("cmd-"+requested+"-status");status.textContent="Refreshing…";
  var path=({health:"command-health",analytics:"command-analytics",branches:"command-branches"})[requested];
  if(requested==="analytics")path+="?days="+encodeURIComponent($("cmd-period").value);
  try{
   var response=await fetch(options.base+"/api/admin/presence/"+path,{headers:{Authorization:"Bearer "+options.getToken()},cache:"no-store",signal:controller?.signal});
   if(rev!==generation)return;if(response.status===401){options.lock("Session expired. Enter your password again.");return}if(!response.ok)throw Error("Unavailable");
   var data=await response.json();if(rev!==generation)return;
   ({health:renderHealth,analytics:renderAnalytics,branches:renderBranches})[requested](data);
   status.textContent="Updated "+options.date(data.observed_at)+" MYT";
  }catch(e){if(rev===generation){clearData();rev=generation;status.textContent="Unavailable — retrying automatically."}}
  finally{if(rev===generation&&options.getToken()&&view===requested)timer=setTimeout(refresh,30000)}
 }
 document.querySelectorAll("[data-command-tab]").forEach(function(b){b.addEventListener("click",function(){updateView(b.dataset.commandTab)})});
 document.querySelectorAll("[data-command-refresh]").forEach(function(b){b.addEventListener("click",refresh)});
 $("cmd-period").addEventListener("change",refresh);
 return {lock:function(){clearData();updateView("live")},open:function(){updateView("live")}};
};
