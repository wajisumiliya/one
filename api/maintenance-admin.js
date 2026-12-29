// Server-to-server maintenance control; never expose the gateway key to browsers.
export function createMaintenanceProxy({env=process.env,fetchImpl=fetch,equalPassword}) {
 const config=()=>{
  if(env.MAINTENANCE_CONTROL_ENABLED!=="true" || typeof env.MAINTENANCE_CONTROL_KEY!=="string" || env.MAINTENANCE_CONTROL_KEY.length<32) return null;
  try {
   const url=new URL(env.MAINTENANCE_CONTROL_URL);
   if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/v1/control") return null;
   return {url:url.href,key:env.MAINTENANCE_CONTROL_KEY};
  }catch{return null}
 };
 return async function proxy(req,res){
  const target=config();
  if(!target) return res.status(503).json({error:"Maintenance control is not configured and verified yet."});
  let body;
  if(req.method==="POST"){
   const data=req.body;
   if(!data || typeof data!=="object" || Array.isArray(data) || !equalPassword(data.password)) return res.status(403).json({error:"Administrator password confirmation failed."});
   const {scope,enabled,revision,message,startAt,endAt}=data;
   body=JSON.stringify({scope,enabled,revision,message,startAt,endAt});
  }
  try{
   const upstream=await fetchImpl(target.url,{method:req.method,headers:{Authorization:"Bearer "+target.key,"Content-Type":"application/json"},body,redirect:"error",signal:AbortSignal.timeout(6000),cache:"no-store"});
   if(upstream.status===409) return res.status(409).json({error:"Maintenance state changed. Refresh and try again."});
   if(upstream.status===400) return res.status(400).json({error:"Invalid maintenance settings."});
   if(!upstream.ok) return res.status(503).json({error:"Maintenance controller unavailable."});
   const result=await upstream.json();
   if(!Number.isSafeInteger(result.revision)||typeof result.effective!=="object"||!Array.isArray(result.audit)) throw Error("Invalid state");
   return res.json(result);
  }catch{return res.status(503).json({error:"Maintenance controller unavailable."})}
 };
}
