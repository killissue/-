// Produce a project-local Aura bundle without running the Forma server or changing its UI.
import {createRequire} from 'node:module';
import {mkdir,copyFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const [out,...rest]=process.argv.slice(2);
if(!out||rest.length)throw Error('node integrations/aura-clash-ui/build.mjs NEW_OUTPUT_DIRECTORY');
const root=new URL('./',import.meta.url), req=createRequire(import.meta.url);
const {build}=createRequire(req.resolve('vite/package.json'))('esbuild');
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('upstream/src/all.js',root))],outfile:'aura-clash.js',bundle:true,write:false,format:'esm',minify:true,target:'es2022',loader:{'.css':'text'},define:{__SOUNDS__:JSON.stringify('./unused-samples/')},banner:{js:'/* Aura Clash UI, Copyright (c) 2026 Justin Finkelman, MIT. See LICENSE. */'}});
const dir=resolve(out);await mkdir(dir);
await writeFile(join(dir,'aura-clash.js'),outputFiles[0].contents,{flag:'wx'});await copyFile(new URL('upstream/LICENSE',root),join(dir,'LICENSE'));
console.log(JSON.stringify({ok:true,files:['aura-clash.js','LICENSE'],bytes:outputFiles[0].contents.length}));
