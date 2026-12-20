import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const asset=name=>readFileSync(new URL('../public/'+name,import.meta.url),'utf8');
const ids=html=>[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
test('Ultra interface retains unique IDs and the existing login, registry, audit and dialog bindings',()=>{
 const login=asset('login.html'),workspace=asset('index.html');
 for(const [html,required] of [[login,['login-form','email','password','code','signin','login-status','iam-time','iam-date']],[workspace,['identity','refresh','logout','message','overview','metrics','coverage','apps','capabilities','registry','application','source','role','status','search','registry-summary','branch-counts','accounts','download','print','print-registry','import-app','import-file','import','audit','events','sessions','sync-dialog','sync-text','sync-code','copy-code','open-app','management-dialog','management-form','management-title','management-fields','management-code','management-status','management-submit','management-close','workspace-time','workspace-date']]]){
  const list=ids(html);assert.equal(new Set(list).size,list.length);for(const id of required)assert.ok(list.includes(id),id);
  assert.match(html,/src="\/iam\/Logo.jpeg"/);assert.doesNotMatch(html,/<script[^>]+src="https?:/i);
 }
 assert.match(login,/<input id="password" type="password" autocomplete="current-password" required/);
 assert.match(login,/<input id="code"[^>]+autocomplete="one-time-code"[^>]+required/);
 assert.match(workspace,/<input id="management-code"[^>]+autocomplete="one-time-code"[^>]+required/);
 assert.match(workspace,/id="registry"[^>]+hidden/);assert.match(workspace,/id="audit"[^>]+hidden/);
});
test('Ultra stylesheet retains responsive, reduced motion and print rules with no forced scaling',()=>{
 const css=asset('style.css');
 assert.match(css,/\.enterprise-workspace main\s*\{[^}]*width:100%/);
 assert.match(css,/@media\s*\(max-width:620px\)/);
 assert.match(css,/@media\s*\(prefers-reduced-motion:reduce\)/);
 assert.match(css,/@media print/);
 assert.match(css,/\[hidden\]\s*\{\s*display:\s*none\s*!important/);
 assert.doesNotMatch(css,/@import|\bzoom\s*:|url\(["']?https?:/i);
});
