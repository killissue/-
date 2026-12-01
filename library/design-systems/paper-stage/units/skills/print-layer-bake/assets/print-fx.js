/* 印刷层烘焙（rim 裁边＋折线接触暗带）— 参考实现摘录
 *
 * 出处：paper-stage-pack 1.4，common/papercraft.js（下方代码为逐字摘录，
 * 仅加本文件头）。摘录范围：PRINT_FX_DEFAULT 定版常数、resolveFx（默认
 * 组装语义）、printFx（印刷层本体）。依赖同文件的工具函数 clamp() 与
 * fbm()，以及 Canvas 2D 环境（document.createElement('canvas') /
 * getImageData）；本摘录由两绘卡器经 stylizeCard 的可选第 4 参 fx 调用，
 * 接入其他烘焙管线时按 SKILL.md 的机制说明重实现即可。
 *
 * 语义总览：
 *   印刷层是绘卡的默认环节（1.4 转正）：规格无 rim/contactBand 块 →
 *   套用 PRINT_FX_DEFAULT（强版定版参数）；写块 → 按件合并覆盖；
 *   rim:false / contactBand:false → 按件关闭；printFx:false → 整层
 *   关闭（关闭路径与转正前管线逐像素等价）；无 feet 的卡只套 rim。
 *   printFx 只写 RGB、从不改 alpha——基座锁死、重叠规则与 manifest
 *   几何不因印刷层变化。
 *   注意：printFx 内部的 ?? 回退值是初版试验值，仅作底层兜底；绘卡器
 *   永远传入 resolveFx 以 PRINT_FX_DEFAULT 组装好的完整对象。
 */

  /* PRINT LAYER pack defaults — 1.4 定版 (user ruling 2026-12-02: the run-28
     STRONG trial preset becomes the pack-wide bake default). SINGLE SOURCE:
     both painters obtain fx exclusively through resolveFx below; never copy
     these numbers into a painter or a spec. Trial record:
     trials/rim-contact/README.md; promotion record: EXPERIMENT.md §17. */
  const PRINT_FX_DEFAULT = {
    rim: { linePx: 2.0, lineStrength: 1.0, lineDarken: 0.65, lineMix: 0.60, lipPx: 2.5, lipStrength: 1.0, jitter: 0.8 },
    contactBand: { heightPx: 100, amount: 0.20, color: [60, 34, 14] }
  };
  /* Resolve the print-layer fx for one card spec (pack 1.4 semantics):
       spec.printFx === false        -> null (whole print layer off)
       piece absent / true           -> PRINT_FX_DEFAULT for that piece
       piece === false               -> that piece off (rim:false / contactBand:false)
       piece === { ... }             -> piece merged over the default (override)
       feetY == null (no ground contact, e.g. flags / letters)
                                     -> contactBand cannot apply, rim still does
     Returns null when nothing applies, so stylizeCard stays pixel-identical
     to the pre-1.4 pipeline for opted-out cards. */
  function resolveFx(spec, lightDir, feetY){
    if(!spec || spec.printFx===false) return null;
    const piece=(v,def)=>{
      if(v===false) return null;
      if(v===true||v==null) return {...def};
      return {...def,...v};
    };
    const rim=piece(spec.rim, PRINT_FX_DEFAULT.rim);
    const contactBand=(feetY==null)?null:piece(spec.contactBand, PRINT_FX_DEFAULT.contactBand);
    if(!rim&&!contactBand) return null;
    return { rim, contactBand, lightDir, feetY };
  }
  /* Papercraft PRINT LAYER (ported mechanisms, MIT — xikhar/papercraft):
     1) rim: a cut edge printed INSIDE the card alpha — a dark-brown hairline
        (print mean darkened, mixed toward #4a2812) around the silhouette,
        plus a warm paper-core lip (mean mixed 0.78 toward #fff3d6) ONLY on
        edges facing the stage light, its width scaled by the edge normal's
        dot with the light direction and jittered by seeded noise (hand-cut
        unevenness). Never pure white, never a uniform full-perimeter band.
        The ground-contact edge (downward normal at the card's ink bottom)
        is SKIPPED: a fold/ground line has no cut edge.
     2) contactBand: a linear gradient dark band at the card root (above the
        feet line) so the card reads as standing on the ground.
     Both operate strictly inside the existing alpha (alpha channel is never
     modified), so base-lock / overlap behaviour is unchanged by construction.
     fx.rim: true | {linePx, lipPx, jitter, lineStrength, lipStrength,
                     lineDarken (mean->black mix, default 0.5),
                     lineMix (then ->#4a2812 mix, default 0.45)}
     fx.contactBand: true | {heightPx, amount, color:[r,g,b]}
     fx.lightDir: stage light_dir {dx, dy} (shadow shear); fx.feetY: root line.
     NOTE: the ?? fallbacks inside this function are low-level legacy defaults
     (the original trial values). Painters never rely on them — they pass the
     fully-resolved objects built by resolveFx from PRINT_FX_DEFAULT (1.4). */
  function printFx(src,fx,seed){
    const W=src.width,H=src.height;
    const g=src.getContext('2d');
    const img=g.getImageData(0,0,W,H), d=img.data, N=W*H;
    const A=new Float32Array(N);
    let mr=0,mg=0,mb=0,mn=0,inkBottom=-1;
    for(let i=0;i<N;i++){const a=d[i*4+3];A[i]=a/255;
      if(a>128){mr+=d[i*4];mg+=d[i*4+1];mb+=d[i*4+2];mn++;const y=(i/W)|0;if(y>inkBottom)inkBottom=y;}}
    if(mn===0)return src;
    mr/=mn;mg/=mn;mb/=mn;
    const mixc=(c,t,f)=>[c[0]+(t[0]-c[0])*f,c[1]+(t[1]-c[1])*f,c[2]+(t[2]-c[2])*f];
    // ---- contact band (under the rim, root gradient) ----
    const cb=fx.contactBand?(fx.contactBand===true?{}:fx.contactBand):null;
    if(cb&&fx.feetY!=null){
      const hPx=cb.heightPx??72, amount=cb.amount??0.12, col=cb.color??[60,34,14];
      const yTop=Math.max(0,Math.round(fx.feetY-hPx)), yBot=Math.min(H-1,Math.round(fx.feetY));
      for(let y=yTop;y<=yBot;y++){
        const f=hPx>0?(y-(fx.feetY-hPx))/hPx:1, a=amount*clamp(f,0,1);
        if(a<=0)continue;
        for(let x=0;x<W;x++){const i=y*W+x,av=A[i];if(av<0.04)continue;
          const s=a*av, j=i*4;
          d[j]=d[j]*(1-s)+col[0]*s; d[j+1]=d[j+1]*(1-s)+col[1]*s; d[j+2]=d[j+2]*(1-s)+col[2]*s;}
      }
    }
    // ---- rim (inside-alpha cut edge) ----
    const rm=fx.rim?(fx.rim===true?{}:fx.rim):null;
    if(rm&&fx.lightDir){
      const linePx=rm.linePx??1.2, lipPx=rm.lipPx??1.5, jitter=rm.jitter??0.8;
      const lineStr=rm.lineStrength??0.9, lipStr=rm.lipStrength??0.85;
      const lineDark=rm.lineDarken??0.5, lineMix=rm.lineMix??0.45;
      // chamfer distance (px) from every opaque pixel to the nearest transparent one
      const INF=1e6, dist=new Float32Array(N);
      for(let i=0;i<N;i++)dist[i]=A[i]>0.5?INF:0;
      const SQ2=1.41421356;
      for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(dist[i]===0)continue;
        let m=dist[i];
        if(x>0)m=Math.min(m,dist[i-1]+1); if(y>0)m=Math.min(m,dist[i-W]+1);
        if(x>0&&y>0)m=Math.min(m,dist[i-W-1]+SQ2); if(x<W-1&&y>0)m=Math.min(m,dist[i-W+1]+SQ2);
        dist[i]=m;}
      for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){const i=y*W+x;if(dist[i]===0)continue;
        let m=dist[i];
        if(x<W-1)m=Math.min(m,dist[i+1]+1); if(y<H-1)m=Math.min(m,dist[i+W]+1);
        if(x<W-1&&y<H-1)m=Math.min(m,dist[i+W+1]+SQ2); if(x>0&&y<H-1)m=Math.min(m,dist[i+W-1]+SQ2);
        dist[i]=m;}
      // light direction: shadows shear toward (dx, dy) per unit height, so the
      // light itself sits toward (-dx, -dy) in screen space (y down).
      const Lx=-fx.lightDir.dx, Ly=fx.lightDir.dy*-1, Ll=Math.hypot(Lx,Ly)||1, lx=Lx/Ll, ly=Ly/Ll;
      const lineCol=mixc(mixc([mr,mg,mb],[0,0,0],lineDark),[0x4a,0x28,0x12],lineMix);
      const lipCol=mixc([mr,mg,mb],[0xff,0xf3,0xd6],0.78);
      const maxD=linePx+lipPx+jitter+0.5;
      for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
        const i=y*W+x, dd=dist[i];
        if(dd===0||dd>maxD)continue;
        // outward normal from the alpha gradient (gradient points inward)
        const gx=(A[i+1]-A[i-1]), gy=(A[i+W]-A[i-W]);
        const gl=Math.hypot(gx,gy); if(gl<1e-4)continue;
        const nx=-gx/gl, ny=-gy/gl;
        // skip the ground-contact edge: downward normal at the ink bottom (fold line)
        if(ny>0.55&&y>=inkBottom-2)continue;
        const facing=nx*lx+ny*ly;
        const j=i*4;
        // dark hairline at the very edge
        const ls=lineStr*clamp(1.25-dd/(linePx+0.6),0,1);
        if(ls>0){d[j]=d[j]*(1-ls)+lineCol[0]*ls; d[j+1]=d[j+1]*(1-ls)+lineCol[1]*ls; d[j+2]=d[j+2]*(1-ls)+lineCol[2]*ls;}
        // warm lip just inside the line, lit side only, width ~ facing + jitter
        if(facing>0.05){
          const jit=(fbm(x*0.08,y*0.08,(seed||1)+913,2)-0.5)*jitter;
          const lipW=linePx+facing*lipPx+jit;
          if(dd>linePx*0.55&&dd<=lipW){
            const ss=lipStr*clamp((lipW-dd)/(lipPx*0.7+0.4),0,1)*clamp(facing*1.6,0,1);
            if(ss>0){d[j]=d[j]*(1-ss)+lipCol[0]*ss; d[j+1]=d[j+1]*(1-ss)+lipCol[1]*ss; d[j+2]=d[j+2]*(1-ss)+lipCol[2]*ss;}
          }
        }
      }
    }
    g.putImageData(img,0,0);
    return src;
  }
