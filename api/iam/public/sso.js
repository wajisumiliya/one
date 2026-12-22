const app=location.pathname.endsWith('/payroll')?'payroll':'school';
const name=app==='payroll'?'Payroll':'School Purchase';
document.getElementById('app-name').textContent=name;
const endpoint=app==='payroll'?'/iam/api/sso/payroll/authorize':'/iam/api/sso/authorize';
const params=new URLSearchParams(location.search),state=params.get('state'),challenge=params.get('challenge');
const button=document.getElementById('continue'),status=document.getElementById('status');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
history.replaceState(null,'',location.pathname);
if(!valid(state)||!valid(challenge)){button.disabled=true;status.textContent='Invalid request. Start again from IAM.'}
button.addEventListener('click',async()=>{
 button.disabled=true;status.textContent='Checking your IAM session…';
 try{
  const r=await fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({state,challenge})});
  if(r.status===401)throw Error('Sign in to IAM, then launch the application again.');
  if(!r.ok)throw Error('Single sign-on unavailable. Start again from IAM.');
  const u=new URL((await r.json()).callback);
  const payload=app==='payroll'?new URLSearchParams(u.hash.slice(1)):u.searchParams;
  const fixed=app==='payroll'?u.origin==='https://hasanihub.onrender.com'&&u.pathname==='/'&&u.search==='?iam_sso=callback':u.origin==='https://hasani-school-purchase.pages.dev'&&u.pathname==='/api/auth/sso/callback';
  if(!fixed||payload.get('state')!==state||!valid(payload.get('code')))throw Error('Invalid sign-on response.');
  location.replace(u.href);
 }catch(e){status.textContent=e.message;}
});
