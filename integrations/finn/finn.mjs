// Local module adapter of Finn V6 light.js / rhythm.js from the user-provided
// Finn light pack. Independent from the original canvas globals or S().
const finite=(v,name)=>{if(typeof v!=="number"||!Number.isFinite(v))throw new TypeError(name+" must be finite");return v};
const positive=(v,name)=>{finite(v,name);if(v<=0)throw new RangeError(name+" must be > 0");return v};
const clamp=(v)=>Math.max(0,Math.min(1,v));
const S=(a,b,t)=>{const u=clamp((t-a)/(b-a));return u*u*(3-2*u)};
function hex(color){if(typeof color!=="string"||!/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(color))throw new TypeError("glow color must use #RRGGBB or #RRGGBBAA");return color;}
export const FinnLight=Object.freeze({
  /** Canvas arc on the illuminated side: positions/radii in scene units, angles radians. */
  rim(ctx,x,y,r,a,b,w,color){
    for(const [v,n] of [[x,"x"],[y,"y"],[a,"start angle"],[b,"end angle"]])finite(v,n);
    positive(r,"radius");positive(w,"width");
    ctx.save();try{ctx.lineCap="round";ctx.beginPath();ctx.arc(x,y,r,a,b);ctx.lineWidth=w;ctx.strokeStyle=color;ctx.stroke();}finally{ctx.restore();}
  },
  /** Local radial light. Supports explicit 6/8-digit HEX; inherits alpha and transform. */
  glow(ctx,x,y,r,color){
    finite(x,"x");finite(y,"y");positive(r,"radius");hex(color);
    ctx.save();try{const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+"00");ctx.fillStyle=g;ctx.fillRect(x-r,y-r,2*r,2*r);}finally{ctx.restore();}
  },
});
export const FinnRhythm=Object.freeze({
  /** Local time in seconds, positive BPM. Returns eased travel seconds and 0..1 pulse. */
  beat(seconds,bpm=120){
    finite(seconds,"seconds");positive(bpm,"bpm");
    const beat=seconds*bpm/60,phase=beat-Math.floor(beat);
    const x=clamp((phase-.02)/.5);
    return {travel:seconds+.145*(x*x*(3-2*x)-phase)*120/bpm,pulse:Math.exp(-7*phase)};
  },
  /** Shot progress (0..1, clamped); returns an independent layer scale multiplier. */
  zoom(progress){
    const u=clamp(finite(progress,"progress"));
    return 1+.041*S(.02,.22,u)+.028*S(.46,.6,u)-.041*S(.82,1,u);
  },
});
