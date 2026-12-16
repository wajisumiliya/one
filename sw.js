// Cache only the workspace shell, never proxied applications or their assets.
const CACHE="hasani-workspace-shell-v4";
const SHELL=new Set(["/","/index.html","/manifest.webmanifest","/assets/logo.webp","/assets/background.webp","/assets/hasanione-icon-32.png","/assets/hasanione-icon-180.png","/assets/hasanione-icon-192.png","/assets/hasanione-icon-512.png"]);
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
 for(const key of await caches.keys()) if(key.startsWith("hasani-workspace-shell-")&&key!==CACHE) await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
 const req=event.request,url=new URL(req.url);
 if(req.method!=="GET"||url.origin!==self.location.origin||!SHELL.has(url.pathname))return;
 event.respondWith((async()=>{
  try{
   const res=await fetch(req,{cache:"no-cache"});
   if(res.ok){const cache=await caches.open(CACHE);await cache.put(req,res.clone());}
   return res;
  }catch(error){const cached=await caches.match(req,{cacheName:CACHE});if(cached)return cached;throw error;}
 })());
});
