const $=id=>document.getElementById(id);
$('login-form').addEventListener('submit',async e=>{
 e.preventDefault();$('signin').disabled=true;$('login-status').textContent='Verifying credentials and MFA…';
 try{
  const r=await fetch('/iam/api/login',{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:$('email').value,password:$('password').value,code:$('code').value})});
  const data=await r.json();$('password').value='';$('code').value='';
  if(!r.ok)throw Error(data.error||'Sign-in failed');
  location.replace('/iam/');
 }catch(e){$('login-status').textContent=e.message;$('password').value='';$('code').value=''}
 finally{$('signin').disabled=false}
});

// Display-only Malaysia clock; independent of authentication.
const clockTime=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const clockDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kuala_Lumpur',weekday:'short',day:'2-digit',month:'short',year:'numeric'});
function updateClock(){const now=new Date();if($('iam-time')){$('iam-time').textContent=clockTime.format(now);$('iam-time').dateTime=now.toISOString();$('iam-date').textContent=clockDate.format(now)}}
updateClock();setInterval(updateClock,1000);
