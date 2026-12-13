const CACHE="hasani-workspace-shell-v2";
const SHELL=["/","/index.html","/manifest.webmanifest","/assets/logo.webp","/assets/background.webp","/assets/app-icon.svg"];
self.addEventListener("install",event=>{
 event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
 event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",event=>{
 const req=event.request;
 const url=new URL(req.url);
 if(req.method!=="GET"||url.origin!==self.location.origin||url.pathname.startsWith("/api/"))return;
 // Never serve stale backend configuration; admin must read the latest deployed URL.
 if(url.pathname==="/config.js"){
  event.respondWith(fetch(req,{cache:"no-store"}));
  return;
 }
 if(req.mode==="navigate"){
  event.respondWith(fetch(req).then(res=>{
   if(res.ok){const copy=res.clone();caches.open(CACHE).then(cache=>cache.put(req,copy))}
   return res;
  }).catch(()=>caches.match(req).then(cached=>cached||caches.match("/index.html"))));
  return;
 }
 event.respondWith(caches.match(req).then(cached=>cached||fetch(req).then(res=>{
  if(res.ok){const copy=res.clone();caches.open(CACHE).then(cache=>cache.put(req,copy))}
  return res;
 })));
});
