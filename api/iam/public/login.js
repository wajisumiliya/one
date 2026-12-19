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
