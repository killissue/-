/* pictogram-figure-pack · figure/contact.js — 接触对齐工具 (v1.5)
   方法抽自双人互动小样 (2026-12-29, 站台滑倒扶住+递箱交接实测:
   扶住段手掌-接触点最大差 0.32px, 递箱两手最大差 3.4px, 近静止帧 0%)。
   骨骼包管「长什么样、能摆什么姿势」, motion.js 管「姿势之间怎么动」,
   本模块管「两只手/手与道具怎么真正碰上」: 接触点先定, 手掌 IK 反解钉住,
   不靠手摆姿势凑位置 (凑出来的接触一动就穿帮)。
     ① pinHand — 把一只手钉到世界坐标接触点 (p 权重混入, 伸手/松手过渡)
     ② catchHand — 扶住: 接触点取对方手掌锚点, 扶者手钉上去
     ③ handoff — 递物: 两人手同钉道具握点, 交接段两手同握一点
     ④ contactReach / contactDist / measureContact — 可达性与误差测量 (审计同口径)
   顺序铁律: 先算被扶者/道具的接触点, 再钉扶者/接者; idle 生命层先加、
   pinHand 后加 (反过来 idle 会把钉好的手晃开, 接触误差立刻回来)。
   范围: 只证明手掌-手掌、手掌-握点两类点接触。扶背/推肩等身体表面接触
   需从躯干轮廓取点, 尚未证明, 不在本模块承诺内。
   依赖: geo.js (clamp/lerp), draw.js (sideSkeleton), anchors.js, ik.js。
   锁定几何/图层序/标准色不变; 本模块只改手臂角, 不改小人定义。 */

/* 角度混入走最短弧, 防 IK 解与基础姿势跨 ±180° 时手臂绕大圈。 */
const contactAngleMix = (a, b, p) => a + (((b - a + 540) % 360) - 180) * p;
const contactDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* 可达性: 肩到目标距离 vs 臂全长 (2.75u)。超距时 IK 全伸直也够不到,
   接触误差 = overshootPx, 调用方应先挪人/挪道具, 别指望 pinHand 解决。 */
function contactReach(o, target, arm) {
  const sk = sideSkeleton(o.pose), S = arm === 'L' ? sk.armL.sh : sk.armR.sh;
  const shoulder = [o.x + o.face * o.u * S[0], o.y + o.u * S[1]];
  const distPx = contactDist(shoulder, target), maxPx = (GEO.armU + GEO.armF) * o.u;
  return { reachable: distPx <= maxPx, distPx, maxPx, overshootPx: Math.max(0, distPx - maxPx) };
}

/* ① 把 obj 的手 (arm 'R' 缺省 / 'L') 钉到世界坐标 target。
   p∈[0,1]: 0 不动, 1 手掌精确落点 (可达时误差 ~0), 中间值伸手/松手过渡
   (配 segEase 用)。就地改 obj.pose 并返回 obj。obj 须带最终 x/y/u/face/pose
   (含 idle 已加), 肩位由 pose 脊柱决定, pin 后不要再改脊柱。 */
function pinHand(o, target, p, arm) {
  p = clamp(p === undefined ? 1 : p, 0, 1);
  if (p <= 0) return o;
  const key = arm === 'L' ? 'armL' : 'armR';
  const S = sideSkeleton(o.pose)[key].sh;
  const T = [(target[0] - o.x) / (o.face * o.u), (target[1] - o.y) / o.u];
  const sol = ikSolve(S, T), cur = o.pose[key];
  o.pose[key] = { sh: contactAngleMix(cur.sh, sol.sh, p), el: contactAngleMix(cur.el, sol.el, p) };
  return o;
}

/* ② 扶住: 接触点 = 对方 (faller) 的手掌锚点 (anchor 缺省 handR),
   扶者 (holder) 手钉上去。faller 姿势须已定型 (含 idle) 再调用。
   返回接触点世界坐标。 */
function catchHand(holder, faller, p, o) {
  const contact = anchorsSide(faller)[(o && o.anchor) || 'handR'];
  pinHand(holder, contact, p, o && o.arm);
  return contact;
}

/* ③ 递物交接: 递者 a 与接者 b 的手同钉道具握点 grip。
   pA/pB 各自的钉入权重: 交接段两者都到 1 (两手同握一点),
   之后 pA 退到 0 松手、pB 保持 1 接稳。返回 {grip, handDist, aDist, bDist}。 */
function handoff(a, b, grip, pA, pB, o) {
  pinHand(a, grip, pA, o && o.armA);
  pinHand(b, grip, pB, o && o.armB);
  const pa = anchorsSide(a)[o && o.armA === 'L' ? 'handL' : 'handR'];
  const pb = anchorsSide(b)[o && o.armB === 'L' ? 'handL' : 'handR'];
  return { grip, handDist: contactDist(pa, pb), aDist: contactDist(pa, grip), bDist: contactDist(pb, grip) };
}

/* ④ 接触误差测量: fn(t) 返回该时刻误差 px (如 contactDist(palmSide(r), contact)),
   在 [t0,t1] 按 fps 采样取最大值。审计闸门与小样验收同口径。 */
function measureContact(fn, t0, t1, fps) {
  let maxPx = 0, frames = 0;
  const n = Math.max(1, Math.round((t1 - t0) * (fps || 30)));
  for (let i = 0; i <= n; i++) { maxPx = Math.max(maxPx, fn(t0 + (t1 - t0) * i / n)); frames++; }
  return { maxPx, frames };
}
