/* pictogram-figure-pack · figure/motion.js — 动作工具 (v1.4)
   流畅度方法抽自《出口之争》v2 (2026-12-29, 用户批注「动作流畅度还有待提高」后
   量化修复: 近静止帧 33.1%→0%, 速度突变 -37%)。骨骼包管「长什么样、能摆什么
   姿势」, 本模块管「姿势之间怎么动才像活的」:
     ① 姿势连续轨道 poseTrackCR / actionKeys — Catmull-Rom 过关键姿势, 关节速度
        全程连续; actionKeys 按 预备(后拉蓄力)→出招→过冲跟随→回弹收势 排键。
     ② idle 生命层 idlePose / idleBob — 呼吸+重心+手臂滞后+膝弹, 定格不冻死,
        幅度可调 (标志定格调小 ~0.4, 日常 1)。
     ③ 打击速度凹陷 hitDip — 命中时平滑减速到约四成再加速回来, 打击感不靠冻结。
     ④ 符号连续生长 symbolGrow + drawStar/drawBurst/drawSpeedLines/drawCheck —
        与动作时刻同步连续生长, 不突然出现。
   另: smoothPoseSample 给 12fps 采样片段 (Ajian clips) 做时域平滑去速度台阶;
       blendPose 两姿势 smootherstep 过渡 (替代硬切)。
   依赖: geo.js (clamp/lerp), poses.js (lerpPose); 绘制函数需宿主页全局 ctx。
   锁定几何/图层序/标准色不变; 本模块只动姿势参数与符号, 不改小人定义。 */

/* ---- 缓动 (smootherstep: C2, 加速度也连续; 线性/smoothstep 起止速度归零=走走停停) ---- */
const clamp01 = v => clamp(v, 0, 1);
const smootherstep = p => { p = clamp01(p); return p * p * p * (p * (p * 6 - 15) + 10); };
const segEase = (t, a, b) => smootherstep((t - a) / (b - a));       // t∈[a,b] → 0..1
const easeOutCubicM = p => 1 - Math.pow(1 - clamp01(p), 3);
const backOut = (p, k = 1.4) => { p = clamp01(p); return 1 + (k + 1) * Math.pow(p - 1, 3) + k * Math.pow(p - 1, 2); }; // 过冲回弹 (符号弹出)

/* ---- ① 连续轨道 ---- */
// Catmull-Rom 标量轨道: keys [[t,v],...] 升序; 过键速度连续, 无逐键启停。
function trackCR(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[keys.length - 1][0]) return keys[keys.length - 1][1];
  let i = 0; while (t > keys[i + 1][0]) i++;
  const p0 = keys[Math.max(0, i - 1)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(keys.length - 1, i + 2)];
  const u = (t - p1[0]) / (p2[0] - p1[0]), u2 = u * u, u3 = u2 * u;
  return .5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * u + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3);
}
const POSE_FIELDS = [['spine', 0], ['spine', 1], ['spine', 2], ['armL', 'sh'], ['armL', 'el'], ['armR', 'sh'], ['armR', 'el'], ['legL', 'th'], ['legL', 'knee'], ['legR', 'th'], ['legR', 'knee']];
function poseVector(pose) { return POSE_FIELDS.map(([a, b]) => pose[a][b]); } // 审计/指标用
// 姿势轨道: keys [[t,pose],...]; 每关节角 Catmull-Rom。
function poseTrackCR(keys, t) {
  const out = { spine: [0, 0, 0], armL: {}, armR: {}, legL: {}, legR: {} };
  for (const [a, b] of POSE_FIELDS) out[a][b] = trackCR(keys.map(k => [k[0], k[1][a][b]]), t);
  return out;
}
/* 动作键排布: 把一次出招排成 预备→出招→过冲→收势→停留 的键列, 直接喂 poseTrackCR。
   o = {t0, guard, windup, strike, follow, settle?, dur?} 时刻为相对 t0 的秒偏移,
   缺省沿用打斗片实测节奏 (回合 2.4s: .35 预备 / .68 命中 / .88 过冲 / 1.35 收势)。
   settle 缺省回 guard; 返回 [[t,pose],...]。 */
function actionKeys(o) {
  const t0 = o.t0 || 0, d = o.dur || 2.4;
  const at = (f, pose) => [t0 + f * d / 2.4, pose];
  return [at(0, o.guard), at(.35, o.windup), at(.68, o.strike), at(.88, o.follow || o.strike),
          at(1.35, o.settle || o.guard), at(2.05, o.settle || o.guard), at(2.4, o.next || o.settle || o.guard)];
}
// 两姿势过渡 (场景切换/片段进出): smootherstep, 替代硬切。p∈[0,1]。
const blendPose = (a, b, p) => lerpPose(a, b, smootherstep(p));
/* 时域平滑采样: fn(t)→pose (如 Ajian 12fps 片段), 五点核去线性插值速度台阶。 */
function smoothPoseSample(fn, t) {
  const offs = [[-.12, 1], [-.06, 2], [0, 3], [.06, 2], [.12, 1]];
  let acc = null, ws = 0;
  for (const [o, w] of offs) {
    const q = fn(Math.max(0, t + o)); ws += w;
    if (!acc) {
      acc = JSON.parse(JSON.stringify(q));
      acc.spine = acc.spine.map(v => v * w);
      for (const a of ['armL', 'armR']) for (const b of ['sh', 'el']) acc[a][b] *= w;
      for (const a of ['legL', 'legR']) for (const b of ['th', 'knee']) acc[a][b] *= w;
    } else {
      acc.spine = acc.spine.map((v, i) => v + q.spine[i] * w);
      for (const a of ['armL', 'armR']) for (const b of ['sh', 'el']) acc[a][b] += q[a][b] * w;
      for (const a of ['legL', 'legR']) for (const b of ['th', 'knee']) acc[a][b] += q[a][b] * w;
    }
  }
  acc.spine = acc.spine.map(v => v / ws);
  for (const a of ['armL', 'armR']) for (const b of ['sh', 'el']) acc[a][b] /= ws;
  for (const a of ['legL', 'legR']) for (const b of ['th', 'knee']) acc[a][b] /= ws;
  return acc;
}

/* ---- ② idle 生命层 ---- */
/* idlePose(pose, t, {amp=1, phase=0}): 呼吸(脊柱)+手臂滞后摆+膝弹叠加到姿势副本。
   amp: 日常 1, 标志定格 ~0.4, 0 关闭。phase: 双人同框给不同相位 (如 x*0.01)。 */
function idlePose(pose, t, o) {
  const amp = o && o.amp !== undefined ? o.amp : 1, ph = (o && o.phase) || 0;
  if (amp <= 0) return pose;
  const q = JSON.parse(JSON.stringify(pose)), w = 2.1;
  q.spine[0] += Math.sin(t * w + ph) * 1.6 * amp;
  q.spine[1] += Math.sin(t * w + ph - .5) * .8 * amp;
  q.armL.sh += Math.sin(t * w + ph - 1.1) * 2.4 * amp;
  q.armR.sh += Math.sin(t * w + ph - 1.4) * 2.4 * amp;
  q.armL.el += Math.sin(t * w + ph - 1.6) * 2 * amp;
  q.armR.el += Math.sin(t * w + ph - 1.9) * 2 * amp;
  const bounce = Math.max(0, Math.sin(t * 4.2 + ph)) * 2.2 * amp;
  q.legL.knee += bounce; q.legR.knee += bounce * .8;
  return q;
}
// idleBob(t,{amp,phase}): 整体上下微浮 px (u≈104 基准 2.5px, 调用方按 u/104 缩放)。
const idleBob = (t, o) => Math.sin(t * 4.2 + ((o && o.phase) || 0)) * 2.5 * ((o && o.amp !== undefined) ? o.amp : 1);

/* ---- ③ 打击速度凹陷 ---- */
/* hitDip(t, hits, {width=.35, depth=.035}): 返回重映射后的时间 w(t)。
   每个命中时刻 h 后 width 秒内时间被平滑压慢 (sin² 凹陷, 进出 C1), 最低速度
   = 1 - depth*π/width (缺省 ≈0.69 倍速, 持续约 0.1s 慢放感); 无冻结悬崖。
   要更狠的打击停顿加大 depth (如 .06 → 最低 ≈0.46 倍速), 仍不冻结。
   用法: const t = hitDip(t0, [7.2,9.6,...]); 后续全部用 t 采样。 */
function hitDip(t, hits, o) {
  const width = (o && o.width) || .35, depth = (o && o.depth) || .035;
  let w = t;
  for (const h of hits) { const u = (t - h) / width; if (u > 0 && u < 1) w -= depth * Math.sin(u * Math.PI) ** 2; }
  return w;
}

/* ---- ④ 符号连续生长 ---- */
/* symbolGrow(t, t0, {dur=.3, rise=36}): 命中后符号生长状态 {p, scale, alpha, dy}。
   scale=backOut 过冲弹出, dy 向上漂移 px; p>=1 后保持 (调用方决定何时消失)。 */
function symbolGrow(t, t0, o) {
  const dur = (o && o.dur) || .3, rise = (o && o.rise !== undefined) ? o.rise : 36;
  const p = clamp01((t - t0) / dur);
  return { p, scale: backOut(p), alpha: clamp01(p * 3), dy: -rise * easeOutCubicM(clamp01((t - t0) / 1.1)) };
}
function drawStar(x, y, r, color, rot) {
  if (r <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.fillStyle = color; ctx.beginPath();
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rad = i % 2 ? r * .45 : r; ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rad, Math.sin(a) * rad); }
  ctx.closePath(); ctx.fill(); ctx.restore();
}
// 放射爆线: p∈[0,1] 生长进度 (命中瞬间 0 → 扩散消失 1)。
function drawBurst(x, y, p, color) {
  if (p <= 0 || p >= 1) return;
  ctx.strokeStyle = color; ctx.lineWidth = 10; ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4 + .3, r1 = 30 + p * 90, r2 = r1 + 44 * (1 - p);
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); ctx.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2); ctx.stroke();
  }
}
// 速度线: p∈[0,1] 强度 (出招加速段 sin 包络喂入), dir=运动方向。
function drawSpeedLines(x, y, dir, p) {
  if (p <= 0) return;
  ctx.strokeStyle = 'rgba(20,20,20,.55)'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const yy = y - 120 + i * 60, len = (90 + ((i * 53) % 70)) * p;
    ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x - dir * len, yy); ctx.stroke();
  }
}
// 对勾描画生长: p∈[0,1], (x,y) 中心, s 缩放 (基准宽 ~235px)。
function drawCheck(x, y, p, color, s) {
  if (p <= 0) return;
  ctx.save(); ctx.translate(x, y); ctx.scale(s || .9, s || .9);
  ctx.strokeStyle = color; ctx.lineWidth = 34; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const pts = [[-110, 0], [-30, 84], [125, -92]], L = [Math.hypot(80, 84), Math.hypot(155, 176)], tot = L[0] + L[1];
  let d = easeOutCubicM(p) * tot;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < 2; i++) {
    if (d <= 0) break;
    const f = Math.min(1, d / L[i]);
    ctx.lineTo(pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f);
    d -= L[i];
  }
  ctx.stroke(); ctx.restore();
}

/* ---- 流畅度指标 (审计闸门与片子自检共用) ----
   fluidityMetrics(poseAt, t0, t1, fps): poseAt(t)→pose 采样整段, 返回
   {nearStaticRatio, velJump}。nearStatic: 帧间关节角平均变化 <0.01° 的帧占比
   (冻死帧; idle 层开启时最小 ~0.015°, 朴素线性+定格做法 ~80%); velJump:
   mean|v_i−v_{i−1}|/mean|v| 归一化速度突变 (越小越顺)。
   《出口之争》v1 全片像素口径 nearStatic 33.1%; v2 工具链 0%, velJump 0.308。 */
function fluidityMetrics(poseAt, t0, t1, fps) {
  fps = fps || 30;
  const n = Math.max(2, Math.round((t1 - t0) * fps));
  let prev = poseVector(poseAt(t0)), prevV = null, stat = 0, vSum = 0, jSum = 0, vN = 0;
  for (let i = 1; i <= n; i++) {
    const v = poseVector(poseAt(t0 + (t1 - t0) * i / n));
    const d = v.map((x, j) => x - prev[j]);
    const mean = d.reduce((s, x) => s + Math.abs(x), 0) / d.length;
    if (mean < 0.01) stat++;
    vSum += mean; vN++;
    if (prevV !== null) jSum += Math.abs(mean - prevV);
    prevV = mean; prev = v;
  }
  const meanV = vSum / vN;
  return { nearStaticRatio: stat / n, velJump: meanV > 0 ? (jSum / Math.max(1, vN - 1)) / meanV : 0, meanJointDelta: meanV };
}
