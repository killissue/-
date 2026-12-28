// Frame capture for the pack test stage (same pattern as the film render.mjs).
// usage: node render.mjs <outdir> <frames: "a-b" or "1,2,3"> [step]
import http from 'http'; import fs from 'fs'; import path from 'path';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = req('playwright')); }
catch { ({ chromium } = req('/home/hatch/workspace/stickman-vfx-20261201/node_modules/playwright')); }
const [,, outdir, spec, step = '1'] = process.argv;
fs.mkdirSync(outdir, { recursive: true });
let frames = [];
for (const part of spec.split(',')) { if (part.includes('-')) { const [a, b] = part.split('-').map(Number); for (let f = a; f <= b; f += +step) frames.push(f); } else frames.push(+part); }
const root = path.resolve('.');
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.json') ? 'application/json' : 'text/html' }); fs.createReadStream(p).pipe(s); }).listen(0);
await new Promise(r => srv.on('listening', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
pg.on('pageerror', e => console.log('ERR', e.message));
await pg.goto(`http://localhost:${srv.address().port}/test/stage.html`);
await pg.waitForFunction(() => window.__packReady || window.err, null, { timeout: 120000 });
let rendered = 0; const t0 = Date.now();
for (const f of frames) {
  const fp = path.join(outdir, `f${String(f).padStart(4, '0')}.png`);
  if (process.env.RESUME && fs.existsSync(fp)) continue;
  const d = await pg.evaluate((f) => window.renderFrame(f), f);
  fs.writeFileSync(fp, Buffer.from(d.split(',')[1], 'base64'));
  rendered++;
}
console.log(`done ${rendered}/${frames.length} frames, ${rendered ? ((Date.now() - t0) / rendered).toFixed(0) : 0} ms/frame`);
await b.close(); srv.close();
