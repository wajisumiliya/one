const params=new URLSearchParams(location.search),state=params.get('state'),challenge=params.get('challenge');
const button=document.getElementById('continue'),status=document.getElementById('status');
const valid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
history.replaceState(null,'',location.pathname);
if(!valid(state)||!valid(challenge)){button.disabled=true;status.textContent='Invalid request. Start again from IAM.'}
button.addEventListener('click',async()=>{
 button.disabled=true;status.textContent='Checking your IAM session…';
 try{
  const r=await fetch('/iam/api/sso/authorize',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({state,challenge})});
  if(r.status===401)throw Error('Sign in to IAM, then launch School Purchase again.');
  if(!r.ok)throw Error('Single sign-on unavailable. Start again from IAM.');
  const u=new URL((await r.json()).callback);
  if(u.origin!=='https://hasani-school-purchase.pages.dev'||u.pathname!=='/api/auth/sso/callback'||u.searchParams.get('state')!==state||!valid(u.searchParams.get('code')))throw Error('Invalid sign-on response.');
  location.replace(u.href);
 }catch(e){status.textContent=e.message;}
});
