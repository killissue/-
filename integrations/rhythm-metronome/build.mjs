import {readFileSync,writeFileSync} from 'node:fs';
const read=f=>readFileSync(new URL(f,import.meta.url),'utf8');
const bundle=['engine.mjs','click-wav.mjs','demo.mjs','ui.mjs'].map(f=>read(f).replace(/^export /gm,'')).join('\n');
writeFileSync(new URL('./index.html',import.meta.url),read('index.src.html').replace('/* JS_BUNDLE */',()=>bundle));
