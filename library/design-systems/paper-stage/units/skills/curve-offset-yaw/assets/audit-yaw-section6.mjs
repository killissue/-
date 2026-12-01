/* 曲线偏移审计规则 — 参考实现摘录
 *
 * 出处：paper-stage-pack 1.3.3，audit/audit.mjs 第 (6) 节（逐字摘录，仅加
 * 本文件头）。依赖包审计上下文：stage3d（舞台规格）、shot（镜头表）、
 * line(ok, message)（审计断言收集器，任一 FAIL 使审计 exit 1、渲染拒绝
 * 启动）。规则口径见 SKILL.md 第 5 节。
 */

// (6) v1.3.1 yaw amplitude range + shot curve legality. A (yawAmpDeg) is a
// PEAK: beta(t) = A * curve(t) * sin(...). The spec bounds A to
// [yawAmpMinDeg, yawAmpMaxDeg]; the spec default and any shot-level camera
// override must land inside it (the engine clamps only as a fallback — this
// audit is the gate). The optional shot camera.yawAmpCurve (amplitude
// modulation over shot progress) must have >=2 control points with u in
// [0,1] strictly increasing and v in [0,1].
if (stage3d && stage3d.drift && stage3d.drift.yawAmpMinDeg != null && stage3d.drift.yawAmpMaxDeg != null) {
  const D = stage3d.drift, mn = D.yawAmpMinDeg, mx = D.yawAmpMaxDeg;
  if (D.yawAmpDeg != null) line(D.yawAmpDeg >= mn && D.yawAmpDeg <= mx, `yaw amplitude: stage spec default A=${D.yawAmpDeg} deg within range [${mn}, ${mx}]`);
  const cam = shot.camera || {};
  if (cam.yawAmpDeg != null) line(cam.yawAmpDeg >= mn && cam.yawAmpDeg <= mx, `yaw amplitude: shot camera override A=${cam.yawAmpDeg} deg within range [${mn}, ${mx}]`);
  if (cam.yawAmpCurve != null) {
    const pts = cam.yawAmpCurve;
    let okPts = Array.isArray(pts) && pts.length >= 2, why = '';
    if (okPts) {
      let prevU = -Infinity;
      for (const p of pts) {
        if (!Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number') { okPts = false; why = 'a control point is not a [u, v] number pair'; break; }
        if (p[0] < 0 || p[0] > 1) { okPts = false; why = `u=${p[0]} outside [0, 1]`; break; }
        if (p[0] <= prevU) { okPts = false; why = `u=${p[0]} not strictly increasing`; break; }
        if (p[1] < 0 || p[1] > 1) { okPts = false; why = `v=${p[1]} outside [0, 1]`; break; }
        prevU = p[0];
      }
    } else why = Array.isArray(pts) ? 'fewer than 2 control points' : 'not an array of control points';
    line(okPts, `yawAmpCurve: ${Array.isArray(pts) ? pts.length : 0} control points, u in [0,1] strictly increasing, v in [0,1]${okPts ? '' : ` — ILLEGAL: ${why} in ${JSON.stringify(pts)}`}`);
  }
}
