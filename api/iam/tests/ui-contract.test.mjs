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

test('V3.2 is launcher-first, preserves native sign-in and does not claim access to native sessions',()=>{
 const html=asset('index.html'),js=asset('app.js'),css=asset('style.css');
 assert.match(html,/data-tab="workspace" aria-current="page"/);
 assert.match(html,/<section id="workspace" class="view" aria-labelledby="workspace-title">/);
 assert.match(html,/<section id="overview" class="view" hidden>/);
 assert.match(html,/IAM cannot inspect their browser sessions/);
 assert.match(html,/not independent native sessions/);
 assert.match(js,/current='workspace'/);
 assert.match(js,/function renderWorkspace\(\)/);
 assert.match(js,/if\(app.sso\).*Single sign-on/);
 assert.match(js,/launchHref\(app,'native'\)/);
 assert.match(js,/management-card-\x27\+app.id/);
 assert.match(js,/renderWorkspace\(\);renderOverview\(\)/);
 assert.match(css,/\.workspace-cards\s*\{/);
 assert.doesNotMatch(js,/localStorage|sessionStorage|document\.cookie|<iframe|window\.open/);
});
