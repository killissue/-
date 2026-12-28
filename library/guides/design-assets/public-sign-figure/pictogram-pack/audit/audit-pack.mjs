// Pack audit (pre-render gate). Run from the pack root: node audit/audit-pack.mjs
//  1) gait cycle: support-instant foot contact + no ground penetration (<= 2 px)
//  2) suitcase binding samples (stand + walk): grip deviation <= 2 px, wheel <= 2 px
//  3) every pose-library entry renders without error and non-blank
//  4) front figure mirror symmetry (v1.3: guards the frontTorsoPath arc bug
//     that rendered a lopsided round belly; symmetric pose must mirror-match)
import http from 'http'; import fs from 'fs'; import path from 'path';
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = req('playwright')); }
catch { ({ chromium } = req('/home/hatch/workspace/stickman-vfx-20261201/node_modules/playwright')); }
const root = path.resolve('.');
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!fs.existsSync(p)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': p.endsWith('.js') ? 'text/javascript' : 'text/html' }); fs.createReadStream(p).pipe(s); }).listen(0);
await new Promise(r => srv.on('listening', r));
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await b.newPage({ viewport: { width: 1080, height: 1920 } });
pg.on('pageerror', e => console.log('ERR', e.message));
await pg.goto(`http://localhost:${srv.address().port}/test/stage.html`);
await pg.waitForFunction(() => window.__packReady, null, { timeout: 120000 });
let fail = 0;
const chk = (name, val, limit) => { const ok = val <= limit; if (!ok) fail = 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${typeof val === 'number' ? val.toFixed(3) : val} (limit ${limit})`); };

const gait = await pg.evaluate(() => {
  const o = { x: 0, y: 0, u: 66, face: 1 };
  const gY = 3.38 * 66;
  let maxPen = -1e9, supL = 1e9, supR = 1e9, samples = 0;
  for (let i = 0; i < 720; i++) {
    const g = ajianGaitPose('slow', i / 720 * AJIAN_GAIT.slow.period);
    const a = anchorsSide({ ...o, y: g.yOff * 66, pose: g.pose });
    samples++;
    maxPen = Math.max(maxPen, a.footL[1] - gY, a.footR[1] - gY);
    supL = Math.min(supL, Math.abs(a.footL[1] - gY));
    supR = Math.min(supR, Math.abs(a.footR[1] - gY));
  }
  return { samples, supL, supR, maxPen };
});
console.log(`gait cycle samples: ${gait.samples}`);
chk('support contact L (px)', gait.supL, 2);
chk('support contact R (px)', gait.supR, 2);
chk('max ground penetration (px)', gait.maxPen, 2);

const bind = await pg.evaluate(() => {
  function trial(poseFn) {
    let maxGrip = 0, maxWheel = 0;
    for (let k = 0; k <= 24; k++) {
      const base = childAt(560), caseX = 560 - 58;
      const grip = drawSuitcaseBound(caseX, GY);
      const pose0 = poseFn(k);
      const armR = solveArmIK({ ...base, pose: pose0 }, grip);
      const a = anchorsSide({ ...base, pose: { ...pose0, armR } });
      maxGrip = Math.max(maxGrip, Math.hypot(a.handR[0] - grip[0], a.handR[1] - grip[1]));
      maxWheel = Math.max(maxWheel, Math.abs((grip[1] + 184) - GY));
    }
    return { maxGrip, maxWheel };
  }
  return { stand: trial(() => standPose(0)), walk: trial(k => ajianGaitPose('slow', k / 24 * AJIAN_GAIT.slow.period).pose) };
});
chk('suitcase grip dev, standing (px)', bind.stand.maxGrip, 2);
chk('suitcase grip dev, walking (px)', bind.walk.maxGrip, 2);
chk('suitcase wheel dev (px)', Math.max(bind.stand.maxWheel, bind.walk.maxWheel), 2);

const poses = await pg.evaluate(() => {
  const INKC = '#141414', y = GY - 3.38 * 66;
  const entries = {
    standPose: () => drawFigureSide({ x: 200, y, u: 66, face: 1, color: INKC, pose: standPose(0) }),
    ajianSlow: () => { const g = ajianGaitPose('slow', 0.35); drawFigureSide({ x: 200, y: y + g.yOff * 66, u: 66, face: 1, color: INKC, pose: g.pose }); },
    pointPose: () => drawFigureSide({ x: 200, y, u: 66, face: 1, color: INKC, pose: pointPose() }),
    bowPose: () => drawFigureSide({ x: 200, y: y + bowDrop(24), u: 66, face: 1, color: INKC, pose: bowPose(24) }),
    guideBendPose: () => drawFigureSide({ x: 200, y: y + bowDrop(18), u: 66, face: 1, color: INKC, pose: guideBendPose(18) }),
    thinkPose: () => drawFigureSide({ x: 200, y, u: 66, face: 1, color: INKC, pose: thinkPose() }),
    lerpPose: () => drawFigureSide({ x: 200, y, u: 66, face: 1, color: INKC, pose: lerpPose(standPose(0), pointPose(), 0.5) }),
    waveFrontAt: () => drawFigureFront({ x: 200, y, u: 66, color: INKC, ...waveFrontAt(0.35) }),
    ajianWalk: () => { const g = ajianGaitPose('walk', 0.4); drawFigureSide({ x: 200, y: y + g.yOff * 66, u: 66, face: 1, color: INKC, pose: g.pose }); },
    ajianRun: () => { const g = ajianGaitPose('run', 0.3); drawFigureSide({ x: 200, y: y + g.yOff * 66, u: 66, face: 1, color: INKC, pose: g.pose }); },
    ajianSprint: () => { const g = ajianGaitPose('sprint', 0.2); drawFigureSide({ x: 200, y: y + g.yOff * 66, u: 66, face: 1, color: INKC, pose: g.pose }); },
    ajianSit: () => { const c = ajianClipPose('sit', 2.5); drawFigureSide({ x: 200, y: y - c.bob * 66, u: 66, face: 1, color: INKC, pose: c.pose }); },
    ajianWave: () => { const c = ajianClipPose('06-wave', 2); drawFigureSide({ x: 200, y: y - c.bob * 66, u: 66, face: 1, color: INKC, pose: c.pose }); },
  };
  const out = {};
  for (const [k, fn] of Object.entries(entries)) {
    ctx.fillStyle = '#E9EAED'; ctx.fillRect(0, 0, 1080, 1920);
    fn();
    const d = ctx.getImageData(0, 0, 1080, 1920).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] < 200) n++; }
    out[k] = n;
  }
  return out;
});
for (const [k, v] of Object.entries(poses)) {
  const ok = v > 500; if (!ok) fail = 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} pose renders non-blank: ${k} (dark px ${v})`);
}
const frontSym = await pg.evaluate(() => {
  ctx.fillStyle = '#E9EAED'; ctx.fillRect(0, 0, 1080, 1920);
  drawFigureFront({ x: 540, y: GY - 3.38 * 92, u: 92, color: '#141414', armL: { sh: 6, el: 6 }, armR: { sh: 6, el: 6 }, mouth: null });
  const d = ctx.getImageData(0, 0, 1080, 1920).data;
  let diff = 0, dark = 0;
  for (let y = 0; y < 1920; y++) for (let x = 0; x < 540; x++) {
    const a = d[(y * 1080 + x) * 4] < 200, b = d[(y * 1080 + (1079 - x)) * 4] < 200;
    if (a) dark++;
    if (a !== b) diff++;
  }
  return { diff, dark };
});
chk('front mirror-symmetry diff px', frontSym.diff, Math.max(200, frontSym.dark * 0.01));

await b.close(); srv.close();
console.log(fail ? 'AUDIT: FAIL' : 'AUDIT: PASS');
process.exit(fail);
