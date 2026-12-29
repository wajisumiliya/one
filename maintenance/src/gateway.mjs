import {hasApp, requestKind, maintenanceResponse} from "./policy.mjs";

// Call only after the existing gateway has classified the request as an actual
// application route, not a shared portal asset or the administration screen.
// Return null only when the authoritative state says this application is open.
export async function checkMaintenance(request, env, appId, {kind = requestKind(request)} = {}) {
  if (!hasApp(appId) || !["document","api"].includes(kind)) throw new Error("Invalid maintenance route");
  try {
    const url=new URL("https://maintenance.internal/v1/gate");
    url.searchParams.set("app",appId);
    url.searchParams.set("kind",kind);
    const result=await env.MAINTENANCE_GATE.fetch(new Request(url,{method:"GET",signal:AbortSignal.timeout(5000)}));
    if (result.status===204) return null;
    if (result.status===503 && (result.headers.get("Content-Type") || "").includes(kind==="document"?"text/html":"application/json")) {
      // Controller outages are JSON; return the same safe branded fallback for a document.
      return request.method==="HEAD" ? new Response(null,{status:503,headers:result.headers}) : result;
    }
  } catch {}
  const fallback=maintenanceResponse({message:"Application availability is being checked. Please try again shortly."},kind);
  return request.method==="HEAD" ? new Response(null,{status:503,headers:fallback.headers}) : fallback;
}
