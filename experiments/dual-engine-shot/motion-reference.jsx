import React from "react";
import { AbsoluteFill, Composition, Easing, interpolate, registerRoot, useCurrentFrame } from "remotion";
import timing from "./beats.json";

const clamp={extrapolateLeft:"clamp",extrapolateRight:"clamp"};
const blend=(frame,frames,values)=>interpolate(frame,frames,values,clamp);
const ease=(frame,from,to,amount)=>interpolate(frame,[from,to],[0,amount],{...clamp,easing:Easing.bezier(.45,.04,.42,.96)});

function MaterialStudy({original}) {
  const frame=useCurrentFrame();
  const {onset,rebound,settle}=original?timing:{onset:21,rebound:39,settle:62};
  const recovery=Math.max(rebound+4,Math.round((rebound+settle)*.5));
  const compression=ease(frame,onset,rebound,1)-ease(frame,rebound,recovery,1.22)+ease(frame,recovery,settle,.22);
  const glow=original ? Math.max(0,compression) : 0;
  const warm=original ? blend(frame,[onset,rebound,settle],[0,.82,.27]) : 0;
  const center=original?585:520;
  const palette=original?{ink:"#151230",rim:"#8863b8",light:"#ffd689",edge:"#ffb55d",shade:"#922d29",ground:"#373356"}
    :{ink:"#0d222a",rim:"#406269",light:"#ffd698",edge:"#ee775e",shade:"#662230",ground:"#1f4147"};
  return <AbsoluteFill style={{overflow:"hidden",background:palette.ink}}>
    <div style={{position:"absolute",inset:0,background:`radial-gradient(ellipse at ${center/9.6}% 45%,${palette.ground},transparent 68%),linear-gradient(157deg,transparent,#070b17 92%)`}}/>
    <div style={{position:"absolute",inset:0,opacity:warm,background:"radial-gradient(ellipse at 63% 44%,#703640,transparent 61%)"}}/>
    <svg viewBox="0 0 960 540" width={960} height={540} style={{position:"absolute",inset:0}}>
      <defs>
        <linearGradient id="floor" x1="0" y1="0" x2=".12" y2="1">
          <stop stopColor={palette.ground}/><stop offset="1" stopColor="#0a1120"/>
        </linearGradient>
        <linearGradient id="arc" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={palette.rim} stopOpacity=".12"/><stop offset=".62" stopColor={palette.rim} stopOpacity=".6"/><stop offset="1" stopColor={palette.rim} stopOpacity=".04"/>
        </linearGradient>
      </defs>
      <path d="M0 414H960V540H0z" fill="url(#floor)" opacity=".57"/>
      <path d="M0 414H960M124 540l290-126m440 126L615 414" fill="none" stroke={palette.rim} opacity=".34"/>
      {original?<g fill="none" stroke="url(#arc)" strokeWidth="1.5">
        <path d="M585 450C324 450 263 74 489 73C669 71 844 372 763 456"/>
        <path d="M620 452C392 457 311 94 506 95C684 95 831 341 787 425" transform="translate(-8 0)"/>
        <path d="M373 404C464 100 757 93 820 254" opacity=".5"/>
      </g>:<g fill="none" stroke="url(#arc)">
        <path d="M353 390V224Q353 109 519 101Q683 109 683 224V390"/>
        <path d="M327 391V221Q327 88 519 78Q711 88 711 221V391"/>
      </g>}
      <ellipse cx={center} cy={419} rx={original?226:206} ry={37} fill="#070c16" opacity=".38"/>
      <ellipse cx={center} cy={419} rx={original?155:139} ry={19} fill="none" stroke={palette.rim} opacity=".46"/>
      <path d={original?"M448 377h274l30 40H416z":"M369 378h306l27 34H340z"} fill="#0b1423" stroke={palette.rim}/>
      <path d={original?"M416 417h336v14H416z":"M340 412h362v14H340z"} fill={palette.ground} stroke={palette.rim}/>
      <path d={original?"M452 379h265":"M371 380h301"} stroke={palette.light} strokeOpacity=".4"/>
      <ellipse cx={center} cy={380} rx={85+28*compression} ry={12} fill="#050710" opacity={.79+.1*compression}/>
      {original?<ellipse cx={center} cy={379} rx={96+76*glow} ry={17+8*glow} fill="none" stroke={palette.edge} opacity={glow*.75}/>:null}
    </svg>
    <div style={{position:"absolute",left:center-100,top:192,width:200,height:187,transformOrigin:"50% 100%",
      scale:`${1+.31*compression} ${1-.49*compression}`,translate:`0 ${-13*Math.max(0,-compression)}px`,
      borderRadius:original?"48% 52% 23% 30% / 58% 74% 25% 28%":"48% 49% 36% 42% / 62% 61% 39% 35%",
      border:`2px solid ${palette.edge}`,overflow:"hidden",
      background:`radial-gradient(ellipse at 30% 19%,#fff9da 0%,${palette.light} 13%,${palette.edge} 41%,${palette.shade} 86%)`,
      boxShadow:`inset -14px -24px 34px #331421a0,inset 2px 2px 11px #ffffffa8,0 ${10+12*glow}px ${22+28*glow}px ${palette.edge}47`}}>
      <div style={{position:"absolute",inset:original?"18px 30px":"22px 44px 108px 30px",
        borderRadius:original?"53% 50% 30% 29%":"60%",border:original?"1px solid #fff5ca78":"none",
        background:original?"repeating-linear-gradient(95deg,transparent 0 12px,#ffec9c40 13px,transparent 14px 23px)":"linear-gradient(142deg,#ffffffbf,transparent 65%)",
        rotate:original?"-12deg":"-23deg"}}/>
    </div>
    <div style={{position:"absolute",left:72,top:179,color:"#f6e8d6",fontFamily:"Microsoft YaHei, sans-serif"}}>
      <div style={{width:36,height:3,background:palette.edge,marginBottom:17,boxShadow:`0 0 12px ${palette.edge}88`}}/>
      <div style={{fontSize:original?43:38,fontWeight:650,letterSpacing:3}}>{original?"琥珀回响":"软体回弹"}</div>
      <div style={{fontSize:15,marginTop:14,letterSpacing:4,color:original?"#ddc5d6":"#bbc9c7"}}>{original?"原创动效":"动作参考"}</div>
    </div>
  </AbsoluteFill>;
}

registerRoot(()=><>
  <Composition id="MotionReference" component={MaterialStudy} defaultProps={{original:false}} width={960} height={540} fps={24} durationInFrames={120}/>
  <Composition id="MotionOriginal" component={MaterialStudy} defaultProps={{original:true}} width={960} height={540} fps={24} durationInFrames={120}/>
</>);
