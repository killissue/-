#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uTime;
uniform vec2 uAmp;
uniform int uMode; // 0: tear, 1: peel, 2: wipe
out vec4 fragColor;
#pragma glslify: paperEdge = require('./paper-edge.glsl')
#pragma glslify: paperGrain = require('./paper-grain.glsl')
#pragma glslify: layerShadow = require('./layer-shadow.glsl')
float boxSdf(vec2 p, vec2 halfsize) {
  vec2 a=abs(p)-halfsize;
  return length(max(a,0.0))+min(max(a.x,a.y),0.0);
}
float boxMask(vec2 p,vec2 size) { return 1.0-smoothstep(-.006,.006,boxSdf(p,size)); }
vec2 rot(vec2 p,float a){float c=cos(a), s=sin(a);return mat2(c,s,-s,c)*p;}
float circ(vec2 p,float radius){return 1.0-smoothstep(radius-.005,radius+.005,length(p));}
float seam(vec2 p,float center,float amp,float density){
 return p.x-paperEdge(p.y,center+.38*p.y,amp,density);
}
vec3 frontPaper(vec2 p,float texture){
  vec3 c=vec3(.925,.39,.261)+(texture-.5)*.038+p.y*.035;
  float a=boxMask(p-vec2(-.40,.45),vec2(.20,.020));
  float b=boxMask(p-vec2(-.45,.36),vec2(.15,.009));
  float c2=boxMask(p-vec2(-.59,-.52),vec2(.075,.010));
  return mix(c,vec3(.985,.766,.572),max(a,max(b,c2))*.78);
}
void main() {
  vec2 px=gl_FragCoord.xy;
  bool right=px.x>=uSize.x*.5;
  vec2 p=(vec2(mod(px.x,uSize.x*.5)/(uSize.x*.5),px.y/uSize.y)-.5)*2.18;
  float amp=right?uAmp.y:uAmp.x;
  // Only these side-specific uniforms differ. The motion and all materials are shared.
  float progress=smoothstep(.55,2.4,uTime);
  float drift=smoothstep(.65,2.65,uTime);
  float edge=mix(1.12,uMode==2?-1.28:-.19,progress);
  vec2 sheet=vec2(.85,.73);
  float fixedNoise=paperGrain(p,vec2(375.0,272.0));
  vec3 col=vec3(.91,.882,.817)+(fixedNoise-.5)*.041;
  float guide=max(boxMask(p-vec2(-.98,.86),vec2(.040,.002)),boxMask(p-vec2(-.98,.86),vec2(.002,.04)));
  guide=max(guide,max(boxMask(p-vec2(.98,-.86),vec2(.040,.002)),boxMask(p-vec2(.98,-.86),vec2(.002,.04))));
  col=mix(col,vec3(.36,.37,.35),guide*.7);
  // Faint soft contact shadow, cream backing, then the blue revealed underprint.
  float shadow=layerShadow(boxSdf(p-vec2(.03,-.066),sheet),.085,.32);
  col=mix(col,vec3(.34,.30,.30),shadow);
  vec2 under=rot(p-vec2(.013,-.013),-.035);
  col=mix(col,vec3(.985,.941,.825),boxMask(under,sheet+vec2(.019,.021)));
  float area=boxMask(p,sheet);
  vec3 blue=vec3(.108,.217,.389)+(fixedNoise-.5)*.048+p.y*.029;
  vec2 origin=vec2(.37,-.028);
  float sun=circ(p-origin,.265);
  blue=mix(blue,vec3(.982,.739,.361),sun);
  float arcs=circ(p-origin,.365)-circ(p-origin,.355);
  blue=mix(blue,vec3(.678,.759,.776),arcs*.76);
  float dots=0.0;
  vec2 cell=fract((p+vec2(.02,.03))*17.0)-.5;
  dots=circ(cell,.068)*(1.0-smoothstep(.20,.76,p.y+.38*p.x));
  blue=mix(blue,vec3(.62,.64,.66),dots*.5);
  col=mix(col,blue,area);
  // Cast shadow from the lifted fragment. Calculate the same seam in the fragment's local coords.
  vec2 pivot=vec2(.31,.05);
  vec2 shift=drift*(uMode==1?vec2(.28,.46):vec2(1.36,.59));
  float liftAngle=(uMode==1?.76:.21)*drift;
  vec2 loose=rot(p-pivot-shift,-liftAngle)+pivot;
  vec2 blurPaper=rot(p-pivot-shift-vec2(.025,-.041),-liftAngle)+pivot;
  float soft=layerShadow(max(boxSdf(blurPaper,sheet),-seam(blurPaper,edge,amp,19.0)),uMode==1?.14:.085,uMode==2?0.0:.30*drift);
  col=mix(col,vec3(.16,.19,.25),soft);
  float sd=seam(p,edge,amp,19.0);
  float kept=area*(1.0-smoothstep(-.005,.005,sd));
  float lip=smoothstep(-.039,-.008,sd);
  float fiber=smoothstep(-.068,-.022,sd)*(fixedNoise*.28);
  vec3 face=mix(frontPaper(p,fixedNoise),vec3(.98,.872,.684),max(lip*.95,fiber));
  col=mix(col,face,kept);
  float ld=seam(loose,edge,amp,19.0);
  float looseMask=(uMode==2?0.0:1.0)*boxMask(loose,sheet)*smoothstep(-.002,.008,ld);
  float lgrain=paperGrain(loose,vec2(375.0,272.0));
  vec3 looseColor=mix(frontPaper(loose,lgrain),vec3(.98,.872,.684),1.0-smoothstep(.003,.038,ld));
  col=mix(col,looseColor,looseMask);
  if(abs(px.x-uSize.x*.5)<.95)col=vec3(.70,.67,.61);
  fragColor=vec4(col,1.0);
}
