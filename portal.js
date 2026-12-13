(() => {
"use strict";
const api = String(window.HASANI_API_BASE || "").replace(/\/$/, "");
const enabled = /^https:\/\/[^/]+$/i.test(api);
const host = document.getElementById("apps");
const statusMap = new Map();
const knownIcons = new Map((typeof apps !== "undefined" ? apps : []).map((a,i) => [a[0],a[4]]));
const fallbackIcon = "M3 7h18v14H3z M7 7V4h10v3 M7 12h4 M7 16h3 M15 12h3 M15 16h3";
let announcementData = [];
let installEvent = null;
let hovered = null;
let timeout = null;
const secureTarget = v => {try {const u = new URL(v);return u.protocol === "https:"} catch {return false}};
function make(tag, cls, value) {
 const e = document.createElement(tag);
 if(cls)e.className = cls;
 if(value !== undefined)e.textContent = value;
 return e;
}
const controls = make("div","workspace-controls");
const installBtn = make("button","workspace-control install-control","Install App");
installBtn.type="button";installBtn.hidden=true;
const noticeBtn = make("button","workspace-control notice-control","Notices");
noticeBtn.type="button";noticeBtn.hidden=true;
const noticePanel = make("section","workspace-notice-panel");
noticePanel.hidden=true;noticePanel.setAttribute("aria-label","Company announcements");
noticeBtn.setAttribute("aria-expanded","false");
noticeBtn.addEventListener("click",()=>{
 const show = noticePanel.hidden;
 noticePanel.hidden=!show;
 noticeBtn.setAttribute("aria-expanded",String(show));
});
controls.append(installBtn,noticeBtn);
document.querySelector("header").append(controls);
document.querySelector("main").append(noticePanel);
window.addEventListener("beforeinstallprompt",e => {
 e.preventDefault(); installEvent=e;installBtn.hidden=false;
});
window.addEventListener("appinstalled",()=>{installEvent=null;installBtn.hidden=true});
installBtn.addEventListener("click",async()=>{
 if(!installEvent)return;
 const promptEvent=installEvent;installEvent=null;installBtn.hidden=true;
 try{await promptEvent.prompt();await promptEvent.userChoice}catch{}
});
if("serviceWorker" in navigator && window.isSecureContext){
 window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
}
function renderNotices(items){
 announcementData=items.filter(x=>x&&typeof x.title==="string"&&typeof x.body==="string").slice(0,5);
 noticeBtn.hidden=!announcementData.length;
 noticePanel.replaceChildren();
 if(!announcementData.length){noticePanel.hidden=true;noticeBtn.setAttribute("aria-expanded","false");return}
 noticePanel.append(make("h2","","Company Announcements"));
 for(const a of announcementData){
  const item=make("article","workspace-notice");
  item.append(make("strong","",a.title),make("p","",a.body));
  noticePanel.append(item);
 }
}
function track(id){
 if(!enabled||!id)return;
 const payload=JSON.stringify({id});
 try{
  fetch(api+"/api/launch",{method:"POST",headers:{"Content-Type":"application/json"},body:payload,keepalive:true,mode:"cors"}).catch(()=>{});
 }catch{}
}
function createCard(record,index){
 const title=record.title, url=record.url;
 if(!secureTarget(url))return null;
 const accent=/^#[0-9a-f]{6}$/i.test(record.color) ? record.color : "#1550a3";
 const image=/^assets\/[a-z0-9._-]+\.(webp|png|jpg|jpeg|svg)$/i.test(record.image) ? record.image : "assets/app0.webp";
 const card=make("article","card");
 card.style.setProperty("--accent",accent);
 card.style.setProperty("--order",index);
 const media=make("div","media");
 const wrap=make("div","preview-wrap");
 const img=make("img","preview");
 img.src=image;img.alt=title+" login screen";img.loading="eager";
 img.addEventListener("error",()=>{if(image==="assets/app7.webp"&&img.src.indexOf("app7.svg")<0)img.src="assets/app7.svg"});
 wrap.append(img);media.append(wrap);
 const content=make("div","content");
 const symbol=make("div","symbol");
 const ns="http://www.w3.org/2000/svg";
 const svg=document.createElementNS(ns,"svg");
 svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("fill","none");
 svg.setAttribute("stroke","white");svg.setAttribute("stroke-width","1.7");
 svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
 const path=document.createElementNS(ns,"path");
 path.setAttribute("d",knownIcons.get(title)||fallbackIcon);
 svg.append(path);symbol.append(svg);
 content.append(symbol,make("h2","",title),make("p","",record.description||""));
 const a=make("a","card-hitarea");
 a.href=url;a.setAttribute("aria-label","Open "+title+" login page");
 a.addEventListener("click",()=>track(record.id));
 card.append(media,content,a);
 const status=statusMap.get(record.id);
 if(status&&Date.now()-new Date(status.checked_at).getTime() < 20*60*1000){
  const tag=make("span","app-health "+(status.state==="online"?"is-online":"is-offline"));
  tag.textContent=status.state==="online"?"● Online":"● Unavailable";
  tag.title="Last checked: "+new Date(status.checked_at).toLocaleString();
  card.append(tag);
 }
 if(window.matchMedia("(hover:hover) and (pointer:fine)").matches){
  card.addEventListener("mouseenter",()=>{
   clearTimeout(timeout);hovered=card;
   timeout=setTimeout(()=>{
    if(hovered!==card)return;
    document.getElementById("hover-title").textContent=title;
    const target=document.getElementById("hover-image");
    target.src=img.currentSrc||img.src;target.alt=title+" login screenshot";
    document.getElementById("hover-preview").classList.add("active");
   },240);
  });
  card.addEventListener("mouseleave",()=>{
   clearTimeout(timeout);hovered=null;
   document.getElementById("hover-preview").classList.remove("active");
  });
 }
 return card;
}
async function refresh(){
 if(!enabled)return;
 try{
  const r=await fetch(api+"/api/public",{cache:"no-store",signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error("API unavailable");
  const data=await r.json();
  if(!Array.isArray(data.apps))throw Error("Invalid directory response");
  statusMap.clear();
  for(const s of data.status||[])statusMap.set(s.app_id,s);
  renderNotices(data.announcements||[]);
  // Do not replace the default dashboard unless a valid backend directory was returned.
  const cards=data.apps.slice(0,40).map(createCard).filter(Boolean);
  if(!cards.length)return;
  host.replaceChildren(...cards);
 }catch(e){
  // The static eight-app launch page remains usable if the API is offline.
  console.debug("Workspace API not ready; using built-in application directory.",e.message);
 }
}
refresh();
if(enabled)setInterval(refresh,120000);
})();