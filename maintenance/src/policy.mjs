export const APPS = Object.freeze({
  school: "School Purchase",
  po: "PO Tracker",
  order: "Order System",
  uniform: "Uniform Tracker",
  quotation: "Quotation",
  fleet: "Fleet Care",
  assets: "Company Asset System",
  payroll: "Payroll",
});
export const DEFAULT_MESSAGE = "We are performing system improvements. Please check back shortly.";
const SAFE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {
  status, headers: {...SAFE_HEADERS, "Content-Type": "application/json; charset=utf-8", ...extra},
});
export const hasApp = id => typeof id === "string" && Object.hasOwn(APPS, id);
export function initialState() {
  return {revision: 0, global: null, apps: {}, audit: []};
}
function isActive(rule, now) {
  return !!rule && (rule.startAt === null || Date.parse(rule.startAt) <= now)
    && (rule.endAt === null || now < Date.parse(rule.endAt));
}
export function decision(state, app, now = Date.now()) {
  if (!hasApp(app)) throw new Error("Unknown application");
  const rule = isActive(state.global, now) ? state.global : state.apps[app];
  return isActive(rule, now) ? {active: true, message: rule.message, endAt: rule.endAt} : {active: false};
}
export function snapshot(state, now = Date.now()) {
  return {...state, effective: Object.fromEntries(Object.keys(APPS).map(id => [id, decision(state,id,now).active]))};
}
function date(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) throw new Error("Use a UTC ISO date");
  const result = new Date(value);
  if (!Number.isFinite(result.getTime())) throw new Error("Invalid date");
  return result.toISOString();
}
export function validateChange(input, now = Date.now()) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).some(k => !["scope","enabled","revision","message","startAt","endAt"].includes(k)) ||
      !(input.scope === "all" || hasApp(input.scope)) || typeof input.enabled !== "boolean" ||
      !Number.isSafeInteger(input.revision) || input.revision < 0) throw new Error("Invalid maintenance command");
  const scope = input.scope, revision = input.revision;
  if (!input.enabled) return {scope,revision,enabled:false,rule:null};
  const message = input.message === undefined ? DEFAULT_MESSAGE : input.message;
  if (typeof message !== "string" || !message.trim() || message.length > 300 || /[\x00-\x1f\x7f]/.test(message)) throw new Error("Invalid maintenance message");
  const startAt = date(input.startAt), endAt = date(input.endAt);
  if (startAt && Date.parse(startAt) > now + 30*86400000) throw new Error("Start must be within 30 days");
  if (endAt && (Date.parse(endAt) <= Math.max(now,startAt ? Date.parse(startAt) : now) || Date.parse(endAt) > now + 31*86400000)) throw new Error("End must follow start and be within 31 days");
  return {scope,revision,enabled:true,rule:{message:message.trim(),startAt,endAt}};
}
export function updateState(state, change, now = Date.now()) {
  if (state.revision !== change.revision) return null;
  const next = {...state, revision: state.revision + 1, apps:{...state.apps}};
  if (change.scope === "all") {
    next.global = change.rule;
    if (!change.enabled) next.apps = {}; // Restore all, including scheduled per-app windows.
  } else if (change.rule) {
    next.apps[change.scope] = change.rule;
  } else {
    delete next.apps[change.scope];
  }
  next.audit = [{at:new Date(now).toISOString(),actor:"workspace-admin",scope:change.scope,enabled:change.enabled,rule:change.rule,revision:next.revision}, ...state.audit].slice(0,50);
  return next;
}
const escapeHTML = value => String(value).replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
export function maintenanceResponse({message=DEFAULT_MESSAGE,endAt=null} = {}, kind = "api", artwork = "") {
  const retry = {"Retry-After":"60"};
  if (kind !== "document") return json({error:"Service under maintenance",code:"MAINTENANCE",message,endAt},503,retry);
  const safeArtwork = /^data:image\/webp;base64,[A-Za-z0-9+/=]+$/.test(artwork) ? artwork : "";
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="60"><title>Hasani One | Maintenance</title><style>
  *{box-sizing:border-box}body{min-height:100dvh;margin:0;background:#032e50;color:#f1f6fd;font:16px system-ui,sans-serif;display:grid;place-items:center}.page{max-width:960px;width:100%;padding:24px;text-align:center}.brand{font-size:18px;letter-spacing:.18em;font-weight:650;margin:0 0 10px}.art{width:min(100%,760px);height:auto;border-radius:16px;display:block;margin:0 auto;animation:float 5s ease-in-out infinite}.content{margin:16px auto 0;max-width:560px}h1{font-size:clamp(1.6rem,4vw,2.5rem);margin:0 0 12px}p{line-height:1.6;color:#d5e7f8}.footer{font-size:13px;color:#c0d6e8;margin-top:22px}@keyframes float{50%{transform:translateY(-5px)}}@media(prefers-reduced-motion:reduce){.art{animation:none}}@media(max-width:500px){.page{padding:16px}}
  </style></head><body><main class="page"><p class="brand">HASANI ONE</p>${safeArtwork ? `<img class="art" src="${safeArtwork}" alt="IT support working on a system maintenance warning">` : ""}<section class="content"><h1>System Under Maintenance</h1><p>${escapeHTML(message)}</p>${endAt ? `<p>Expected restoration: <time datetime="${escapeHTML(endAt)}">${escapeHTML(new Intl.DateTimeFormat("en-MY",{timeZone:"Asia/Kuala_Lumpur",dateStyle:"medium",timeStyle:"short"}).format(new Date(endAt)))} MYT</time></p>` : ""}<p class="footer">This page checks again every minute. Hasani Group | Information Technology</p></section></main></body></html>`;
  return new Response(body,{status:503,headers:{...SAFE_HEADERS,...retry,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'"}});
}
export function requestKind(request) {
  if (!["GET","HEAD"].includes(request.method)) return "api";
  const dest = request.headers.get("Sec-Fetch-Dest");
  if (dest) return dest === "document" ? "document" : "api";
  return (request.headers.get("Accept") || "").includes("text/html") ? "document" : "api";
}
