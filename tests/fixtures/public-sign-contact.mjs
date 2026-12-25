// Independent authored probe trajectories, not a mandatory animation template.
export function contactProbe(T,poseAt,kind,t) {
 const rest=poseAt(),vec=(x,y,z)=>new T.Vector3(x,y,z);
 const clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
 const mix=(a,b,u)=>a+(b-a)*u;
 const target=(key,z=0,y=0,planted=true)=>({sole:rest.legs[key].sole.clone().add(vec(0,y,z)),planted});
 let bodyOffset,crouch,soleTargets,freeArmSwing=0;
 if(kind==='hop'){
  const u=clamp((t-.50)/.70);
  if(t<=.5){crouch=.15*smooth(t/.5);bodyOffset=vec(0,0,.04*smooth(t/.5));soleTargets={N:target('N'),F:target('F')};}
  else if(t<1.2){
   const arc=4*u*(1-u),z=.85*u,y=.1*u+.31*arc;
   bodyOffset=vec(0,.10*u+.36*arc,mix(.04,.85,u));
   crouch=.15*(1-smooth(u/.22))+.04*smooth((u-.78)/.22);
   soleTargets={N:target('N',z-.065*arc,y+.065*arc,false),F:target('F',z+.04*arc,y+.105*arc,false)};
   freeArmSwing=.45*Math.sin(pi()*u);
  }else{
   const v=clamp((t-1.2)/.24);
   crouch=t<=1.44?mix(.04,.20,smooth(v)):mix(.20,.045,smooth((t-1.44)/.46));
   bodyOffset=vec(0,.10,mix(.85,.93,smooth((t-1.2)/.46)));
   soleTargets={N:target('N',.85,.10),F:target('F',.85,.10)};
  }
 }else if(kind==='step'){
  const u=smooth(t/.15);
  if(t<=.15){bodyOffset=vec(0,0,0);crouch=.12*u;soleTargets={N:target('N'),F:target('F')};}
  else if(t<=.75){
   const v=clamp((t-.15)/.60),s=smooth(v);
   bodyOffset=vec(0,.02*s,.14*s);crouch=.12;
   soleTargets={N:target('N',.34*s,.12*s+.14*Math.sin(pi()*v),v===1),F:target('F')};
   freeArmSwing=-.22*Math.sin(pi()*v);
  }else if(t<1.35){
   const v=clamp((t-.75)/.60),s=smooth(v);
   bodyOffset=vec(0,.02+.10*s,.14+.20*s);crouch=.12;
   const swing=smooth((v-.19)/.68);
   soleTargets={N:target('N',.34,.12),F:target('F',.34*swing,.12*swing+.18*Math.sin(pi()*v),false)};
   freeArmSwing=.22*Math.sin(pi()*v);
  }else{
   bodyOffset=vec(0,.12,.34+.045*smooth((t-1.35)/.45));crouch=mix(.12,.04,smooth((t-1.35)/.45));
   soleTargets={N:target('N',.34,.12),F:target('F',.34,.12)};
  }
 }else throw Error('probe kind');
 return {bodyOffset,crouch,soleTargets,freeArmSwing};
}
const pi=()=>Math.PI;
