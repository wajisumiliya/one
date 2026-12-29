// Exact fixed upstream mappings from the user's Render rewrite inventory.
// No caller-supplied host or arbitrary proxy URL.
export const ROUTES = Object.freeze([
 {app:"po",source:"/po",origin:"https://hasani-po-tracker.pages.dev",target:"/"},
 {app:"po",source:"/_next/",origin:"https://hasani-po-tracker.pages.dev",target:"/_next/",wild:true},
 {app:"po",source:"/hasani-books-logo-horizontal.png",origin:"https://hasani-po-tracker.pages.dev",target:"/hasani-books-logo-horizontal.png"},
 {app:"po",source:"/teal-pearl-scene.png",origin:"https://hasani-po-tracker.pages.dev",target:"/teal-pearl-scene.png"},
 {app:"po",source:"/hasani-books-logo-stacked.png",origin:"https://hasani-po-tracker.pages.dev",target:"/hasani-books-logo-stacked.png"},
 ...[
  ["school","https://hasani-school-purchase.pages.dev","/"],
  ["assets","https://hbasets.pages.dev","/"],
  ["quotation","https://hbquo.pages.dev","/"],
  ["order","https://hasani-orders.pages.dev","/order/"],
  ["fleet","https://hbfleet.pages.dev","/"],
  ["payroll","https://hasanihub.onrender.com","/payroll/"],
  ["uniform","https://hbuni.pages.dev","/uniform/"],
 ].flatMap(([app,origin,target])=>[
  {app,source:"/"+app,origin,target},
  {app,source:"/"+app+"/",origin,target,wild:true},
 ]),
].map(Object.freeze));

export function resolveRoute(raw) {
 if(typeof raw!=="string"||!raw.startsWith("/")||raw.startsWith("//")||raw.includes("\\")||/[\x00-\x20\x7f]/.test(raw))return null;
 const q=raw.indexOf("?");
 const path=q<0?raw:raw.slice(0,q),query=q<0?"":raw.slice(q);
 // Reject ambiguous path separators / traversal before resolving a fixed upstream.
 if(/%2f|%5c|%00/i.test(path))return null;
 let decoded;try{decoded=decodeURIComponent(path)}catch{return null}
 if(decoded.split("/").some(segment=>segment==="."||segment==="..")||decoded.includes("\\"))return null;
 const r=ROUTES.find(x=>x.wild?path.startsWith(x.source):path===x.source);
 if(!r)return null;
 const target=r.target+(r.wild?path.slice(r.source.length):"")+query;
 const url=new URL(r.origin+target);
 if(url.origin!==r.origin)return null;
 return {app:r.app,url};
}

const HOP=new Set(["connection","keep-alive","proxy-authenticate","proxy-authorization","te","trailer","transfer-encoding","upgrade"]);
export function proxyHeaders(headers, {response=false, host}={}) {
 const dynamic=String(headers.connection||"").split(",").map(v=>v.trim().toLowerCase());
 const next={};
 for(const [name,value] of Object.entries(headers)){
  const lower=name.toLowerCase();
  if(value===undefined||HOP.has(lower)||dynamic.includes(lower)||lower==="host"||
     lower==="forwarded"||lower.startsWith("x-forwarded-")||lower==="x-real-ip")continue;
  next[lower]=value;
 }
 if(response){next["cache-control"]="no-store, max-age=0";delete next.expires;delete next["cdn-cache-control"];delete next["cloudflare-cdn-cache-control"];delete next["surrogate-control"]}
 else{next.host=host;next["x-forwarded-host"]="www.hasanione.com";next["x-forwarded-proto"]="https";delete next["if-none-match"];delete next["if-modified-since"]}
 return next;
}
