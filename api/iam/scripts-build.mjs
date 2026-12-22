import {execFileSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
for(const f of [...readdirSync('src').filter(x=>x.endsWith('.mjs')).map(x=>'src/'+x),'public/app.js','public/login.js','public/sso.js','setup-admin.mjs'])execFileSync(process.execPath,['--check',f],{stdio:'inherit'});
for(const file of ['public/index.html','public/login.html','public/sso.html']){const html=readFileSync(file,'utf8');
if(/<script[^>]*>[^<]+<\/script|\son\w+=/i.test(html))throw Error('Inline script or handler');}
console.log('Render IAM modules and CSP-compatible static assets checked.');
