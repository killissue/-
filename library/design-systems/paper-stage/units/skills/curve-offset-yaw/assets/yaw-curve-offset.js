/* 曲线偏移（绕 Y 轴枢转 yaw）— 参考实现摘录
 *
 * 出处：paper-stage-pack 1.3.3，engine/stage.html（下方代码为逐字摘录，
 * 仅加本文件头与分节注释）。依赖包内全局：DRIFT（舞台规格 drift 块＋
 * 镜头覆盖）、SHOT（镜头表，取 duration）、IMG['plate3d']（超采样底
 * 板）、ctx（合成画布）、W=1080、H=1920。接入其他引擎时，按 SKILL.md
 * 第 4 节的点映射公式重实现即可，本摘录用于核对语义与常数。
 *
 * 注意：yawS() 内的周期兜底字面量 3.5 是历史值——实际周期由规格
 * drift.yawPeriod 供给，1.3.3 定版为 6.0（见 assets/drift-yaw-spec.json），
 * 兜底分支在带规格运行时永不触发。
 *
 * 语义总览：
 *   β(t) = A · curve(t) · sin(2πt/yawPeriod + yawPhase)
 *   A（yawAmpDeg）是峰值上限，受规格范围 [yawAmpMinDeg, yawAmpMaxDeg]
 *   = [3, 5] 约束（审计拦截，boot 钳制兜底）；curve(t) 来自镜头
 *   camera.yawAmpCurve 控制点（smootherstep 插值），缺省 = 首尾包络。
 *   点映射（s = β/A，kc = tan(A)/yawFocalPx）：
 *     x' = x + s·kc·(x−W/2)^2 + LeverPx(y)·s
 *     y' = H/2 + (y−H/2) / (1 − (x−W/2)·kc·s)
 *   一切站在地面的元素共用此映射：底板按映射变形、卡脚位按映射取值
 *   （基座锁死由构造）、卡身乘雅可比。
 */

/* ---- 基础工具（摘自 stage.html 文件头）---- */
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const smootherstep=t=>{t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10);};

/* ---- boot 期镜头覆盖与钳制兜底（摘自 boot() 的 drift 装配段，下方为
 * 原文，置于注释内仅作接线参考）----
 * 数据审计是真正的闸门；这里的 clamp 只是防御性兜底，保证未经审计的
 * 页面也永不越过规格范围。
 *
 * const cam=SHOT.camera||{};
 *       if(cam.yawAmpDeg!=null) DRIFT.yawAmpDeg=cam.yawAmpDeg;
 *       if(DRIFT.mode==='yaw'&&DRIFT.yawAmpMinDeg!=null&&DRIFT.yawAmpMaxDeg!=null)
 *         DRIFT.yawAmpDeg=clamp(DRIFT.yawAmpDeg||4,DRIFT.yawAmpMinDeg,DRIFT.yawAmpMaxDeg);
 *       if(cam.yawAmpCurve) DRIFT.yawAmpCurve=cam.yawAmpCurve;
 */

/* ---- yaw 本体（摘自 stage.html 的 Stage yaw 段）---- */
/* Amplitude modulation (v1.3.1): beta(t) = A * curve(t) * sin(2*pi*t/T+ph).
   A (yawAmpDeg) is the PEAK -- the actual amplitude never exceeds it, and A
   itself is bounded by the spec range [yawAmpMinDeg, yawAmpMaxDeg] = [3, 5]
   (audit gate; boot() clamps defensively). curve(t) in [0,1] comes from the
   shot's camera.yawAmpCurve control points [[u,v],...] (u = shot progress
   0..1, smootherstep between points, legality audited); with no shot curve
   it IS the legacy head/tail envelope below, so default renders are
   identical to v1.3 behaviour. */
function yawCurve(t){
  const P=DRIFT.yawAmpCurve;
  if(P&&P.length>=2){
    const u=clamp(t/SHOT.duration,0,1);
    if(u<=P[0][0]) return P[0][1];
    for(let i=1;i<P.length;i++){
      if(u<=P[i][0]){ const w=smootherstep(clamp((u-P[i-1][0])/(P[i][0]-P[i-1][0]),0,1));
        return P[i-1][1]+(P[i][1]-P[i-1][1])*w; }
    }
    return P[P.length-1][1];
  }
  const es=DRIFT.yawEnvSec||0.5;
  return Math.min(smootherstep(clamp(t/es,0,1)),
                  smootherstep(clamp((SHOT.duration-t)/es,0,1)));
}
function yawS(t){
  if(!DRIFT||DRIFT.mode!=='yaw') return 0;
  const T=DRIFT.yawPeriod||3.5, ph=DRIFT.yawPhase||0;
  return Math.sin(2*Math.PI*t/T+ph)*yawCurve(t);
}
window.__yawAt=t=>(DRIFT&&DRIFT.mode==='yaw')?(DRIFT.yawAmpDeg||4)*yawS(t):0;
function yawKc(){ return Math.tan((DRIFT.yawAmpDeg||4)*Math.PI/180)/(DRIFT.yawFocalPx||6500); }
function yawLever(y){
  const P=DRIFT.yawLever; if(!P||!P.length) return 0;
  if(y<=P[0][0]) return P[0][1];
  for(let i=1;i<P.length;i++){
    if(y<=P[i][0]){
      const u=(y-P[i-1][0])/(P[i][0]-P[i-1][0]), w=u*u*(3-2*u);
      return P[i-1][1]+(P[i][1]-P[i-1][1])*w;
    }
  }
  return P[P.length-1][1];
}
function yawScaleY(u,s){ return 1/(1-u*yawKc()*s); }
/* Map a ground-standing point (x, y) under yaw; returns the draw offset
   {x, y} relative to the rest position plus the map's Jacobian scales
   {jx, jy} at that point (for the card body). Used for cast feet, prop
   feet (== the plate map at the base point: base-lock by construction)
   and, via the host's delta, mounted cue props. */
function yawPoint(x,y,t){
  const s=yawS(t); if(!s) return {x:0,y:0,jx:1,jy:1};
  const u=x-W/2, kc=yawKc(), sy=yawScaleY(u,s);
  const fx=x+s*kc*u*u+yawLever(y)*s;
  const fy=H/2+(y-H/2)*sy;
  return {x:fx-x, y:fy-y, jx:1+2*s*kc*u, jy:sy};
}
window.__yawPoint=(x,y,t)=>yawPoint(x,y,t);
/* Warp the overscan plate by the yaw point map, in two passes through an
   offscreen canvas (W+120 x H, 60 px side margins absorb the band shifts):
   pass A — vertical strips: each strip takes Xmap for its x position/width
   and scaleY about the frame centre for its height (the per-column
   homography of the pivot family); pass B — horizontal bands: each band
   takes LeverPx(band centre)*s as a pure x shift (the depth profile).
   Composition equals the point map to first order; the plate's overscan
   content covers the frame corners at every phase. */
let _yawA=null;
function drawPlateYaw(t){
  const s=yawS(t), plate=IMG['plate3d'];
  if(!s){ const ovx=(plate.naturalWidth-W)/2, ovy=(plate.naturalHeight-H)/2;
    ctx.drawImage(plate,-ovx,-ovy); return; }
  if(!_yawA){ _yawA=document.createElement('canvas'); _yawA.width=W+120; _yawA.height=H; }
  const ax=_yawA.getContext('2d'), kc=yawKc(), STRIP=18;
  ax.clearRect(0,0,_yawA.width,H);
  // Strips/bands are drawn with a 1 px source+dest overlap into the next
  // strip/band (same map on both, so overlapped content coincides): plain
  // abutting rects at fractional coordinates leave semi-transparent seam
  // lines (alpha < 255) along every boundary.
  for(let fx=-108;fx<1188;fx+=STRIP){
    const x1=Math.min(fx+STRIP,1188), uc=(fx+x1)/2-W/2, sy=yawScaleY(uc,s);
    const sl=Math.max(fx-1,-108), sr=Math.min(x1+1,1188);
    const dx0=sl+s*kc*(sl-W/2)*(sl-W/2)+60, dx1=sr+s*kc*(sr-W/2)*(sr-W/2)+60;
    ax.drawImage(plate,sl+108,0,sr-sl,plate.naturalHeight,dx0,H/2-1152*sy,dx1-dx0,plate.naturalHeight*sy);
  }
  let y=0;
  while(y<H){
    const bh=y<900?24:y<1050?12:y<1550?6:y<1750?12:24, y1=Math.min(y+bh,H);
    const shift=yawLever((y+y1)/2)*s;
    const sy0=Math.max(y-1,0), sy1=Math.min(y1+1,H);
    ctx.drawImage(_yawA,60-shift,sy0,W,sy1-sy0,0,sy0,W,sy1-sy0);
    y=y1;
  }
}
