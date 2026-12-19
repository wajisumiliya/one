import {execFileSync} from 'node:child_process';
import {readdirSync,readFileSync} from 'node:fs';
for(const f of [...readdirSync('src').filter(x=>x.endsWith('.mjs')).map(x=>'src/'+x),'public/app.js'])execFileSync(process.execPath,['--check',f],{stdio:'inherit'});
const html=readFileSync('public/index.html','utf8');
if(/<script[^>]*>[^<]+<\/script|\son\w+=/i.test(html))throw Error('Inline script or handler');
console.log('Worker modules and CSP-compatible static assets checked.');
