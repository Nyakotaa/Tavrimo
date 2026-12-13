import {build} from 'esbuild';
await build({entryPoints:['accounts/client.mjs'],bundle:true,minify:true,target:'es2021',outfile:'cloud-bundle.js'});
