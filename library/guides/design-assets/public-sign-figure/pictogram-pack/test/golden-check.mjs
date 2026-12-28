// Golden-frame regression: stand canonical pose rendered by the pack vs the
// film stage's own functions (same arguments, solid background) — geometry
// gate. The gait frame (Ajian slow, v1.2 default) has no film counterpart since
// gaitPose was deleted; it is rendered pack-side only as a non-blank check.
// The front frame is pack-side only since v1.3: the film stage carries the
// pre-v1.3 frontTorsoPath arc bug (lopsided belly), so it is no longer a
// valid front reference; front symmetry is gated by audit-pack.mjs instead.
// usage: node test/golden-check.mjs   (run from the pack root)
import http from 'http'; import fs from 'fs'; import path from 'path';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = req('playwright')); }
catch { ({ chromium } = req('/home/hatch/workspace/stickman-vfx-20261201/node_modules/playwright')); }
const FILM_ROOT = '/home/hatch/workspace/stickman-vfx-20261201';
const PACK_ROOT = path.resolve('.');
function serve(root) {
  return new Promise(res => {
    const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : p.endsWith('.json') ? 'application/json' : 'text/html' }); fs.createReadStream(p).pipe(s); }).listen(0);
    srv.on('listening', () => res(srv));
  });
}
const filmSrv = await serve(FILM_ROOT), packSrv = await serve(PACK_ROOT);
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const filmPg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
filmPg.on('pageerror', e => console.log('FILM ERR', e.message));
await filmPg.goto(`http://localhost:${filmSrv.address().port}/design-pack/stage.html`);
await filmPg.waitForFunction(() => window.ready || window.err, null, { timeout: 120000 });
const packPg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
packPg.on('pageerror', e => console.log('PACK ERR', e.message));
await packPg.goto(`http://localhost:${packSrv.address().port}/test/golden.html`);
await packPg.waitForFunction(() => window.__packReady, null, { timeout: 120000 });
const FILM_DRAW = (kind) => {
  ctx.fillStyle = '#E9EAED'; ctx.fillRect(0, 0, W, H);
  if (kind === 'stand') drawFigureSide({ x: 340, y: GY - 3.38 * 66, u: 66, face: 1, color: '#141414', pose: standPose(0) });
  else if (kind === 'front') drawFigureFront({ x: 340, y: GY - 3.38 * 66, u: 66, color: '#141414', armL: { sh: 6, el: 6 }, armR: { sh: 6, el: 6 }, mouth: { kind: 'arc', h: 0 } });
  return cv.toDataURL('image/png');
};
let fail = 0;
for (const kind of ['stand']) {
  const filmPng = await filmPg.evaluate(FILM_DRAW, kind);
  const packPng = await packPg.evaluate((k) => window.drawGolden(k), kind);
  const cmp = await packPg.evaluate(async ([a, b]) => {
    const load = (src) => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
    const ia = await load(a), ib = await load(b);
    const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height;
    const g = c.getContext('2d');
    g.drawImage(ia, 0, 0); const da = g.getImageData(0, 0, c.width, c.height).data;
    g.clearRect(0, 0, c.width, c.height); g.drawImage(ib, 0, 0); const db = g.getImageData(0, 0, c.width, c.height).data;
    let diffPx = 0, maxCh = 0;
    for (let i = 0; i < da.length; i += 4) {
      const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]), Math.abs(da[i + 3] - db[i + 3]));
      if (d > 0) diffPx++; if (d > maxCh) maxCh = d;
    }
    return { diffPx, maxCh, totalPx: da.length / 4 };
  }, [filmPng, packPng]);
  const identical = filmPng === packPng;
  console.log(`golden ${kind}: png-bytes-identical=${identical} diffPixels=${cmp.diffPx}/${cmp.totalPx} maxChannelDiff=${cmp.maxCh}`);
  if (cmp.diffPx !== 0) fail = 1;
}
const frontPng = await packPg.evaluate(() => window.drawGolden('front'));
console.log(`golden front (pack-only, v1.3 torso fix): rendered=${frontPng.startsWith('data:image/png') && frontPng.length > 1000}`);
if (!(frontPng.startsWith('data:image/png') && frontPng.length > 1000)) fail = 1;
const gaitPng = await packPg.evaluate(() => window.drawGolden('gait'));
console.log(`golden gait (pack-only Ajian slow): rendered=${gaitPng.startsWith('data:image/png') && gaitPng.length > 1000}`);
if (!(gaitPng.startsWith('data:image/png') && gaitPng.length > 1000)) fail = 1;
await b.close(); filmSrv.close(); packSrv.close();
console.log(fail ? 'GOLDEN CHECK: FAIL' : 'GOLDEN CHECK: PASS');
process.exit(fail);
