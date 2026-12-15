import './cloud-build.mjs';
import {cp, mkdir, readFile, writeFile} from 'node:fs/promises';
import {build} from 'esbuild';
const base=new URL(process.env.CAMPUS_BASE || 'https://tavrimo-rea-sync.onrender.com/api/campus/');
if (base.protocol!=='https:' || !base.pathname.endsWith('/')) throw new Error('Expected HTTPS base ending in /');
await mkdir('www',{recursive:true});
for (const file of ['assets','updates.js','cloud-bundle.js','app.js','campus.js','style.css','spotify-dark.css','calendar-update.css','mobile.css','manifest.webmanifest','icon-180.png','icon.svg']) {
  await cp(file,'www/'+file,{recursive:true});
}
const html=await readFile('index.html','utf8');
await writeFile('www/index.html',html.replace('config.js?v=17.0.0','native.js'));
await build({entryPoints:['tools/native.mjs'],bundle:true,outfile:'www/native.js',
  define:{CAMPUS_BASE:JSON.stringify(base.href)}});
