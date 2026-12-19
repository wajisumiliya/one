import {HttpError} from './security.mjs';
import {isAdmin} from './catalog.mjs';
const fields=['username','name','role','branch','active'];
function str(v,max,required=false){
 if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/.test(v)||/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\./.test(v))throw new HttpError(400,'Invalid roster field');
 const s=v.trim();if(required&&!s)throw new HttpError(400,'Missing roster field');return s;
}
export function normalizeRows(values,live=false){
 if(!Array.isArray(values)||!values.length||values.length>5000)throw new HttpError(400,'Roster must contain 1–5000 accounts');
 const seen=new Set();
 return values.map(v=>{
  if(!v||Array.isArray(v)||typeof v!=='object'||Object.keys(v).some(k=>!fields.includes(k)))throw new HttpError(400,'Only username, name, role, branch and active allowed');
  const username=str(v.username??'',254,live),name=str(v.name??'',200),role=str(v.role??'',80,true),branch=str(v.branch??'',500);
  if(!username&&!name)throw new HttpError(400,'Account name or username required');
  if(typeof v.active!=='boolean'&&!(v.active===null&&!live))throw new HttpError(400,'Invalid status');
  if(username){const key=username.toLowerCase();if(seen.has(key))throw new HttpError(400,'Duplicate usernames');seen.add(key)}
  return {username,name,role,branch,active:v.active};
 });
}
export function summarize(rows){return {total:rows.length,admins:rows.filter(r=>isAdmin(r.role)).length,active:rows.filter(r=>r.active===true).length,inactive:rows.filter(r=>r.active===false).length,unknown:rows.filter(r=>r.active===null).length}}
