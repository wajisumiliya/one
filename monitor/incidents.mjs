import { CHECK_KEYS } from '../api/monitor-contract.js';

// A skipped check cannot establish recovery. Keep bounded transition metadata,
// never response bodies, user identifiers, tokens, branch names or counts.
export function transition(previous,checks,at){
 const before=new Set((Array.isArray(previous?.open)?previous.open:[]).filter(k=>CHECK_KEYS.has(k)));
 const failing=new Set(checks.filter(c=>c.state==='fail').map(c=>c.key));
 const passing=new Set(checks.filter(c=>c.state==='pass').map(c=>c.key));
 const opened=[...failing].filter(k=>!before.has(k));
 const recovered=[...before].filter(k=>passing.has(k));
 const open=[...new Set([...before,...failing])].filter(k=>!passing.has(k));
 const history=(Array.isArray(previous?.history)?previous.history:[]).filter(e=>e&&CHECK_KEYS.has(e.key)&&['opened','recovered'].includes(e.event)&&Number.isFinite(Date.parse(e.at)));
 return {opened,recovered,open,history:[...history,...opened.map(key=>({key,event:'opened',at})),...recovered.map(key=>({key,event:'recovered',at}))].slice(-50)};
}
