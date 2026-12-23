import {profile} from "./press-motion";
type Lens={distance:number;pitch?:number;yaw?:number;roll?:number;focus?:number;aperture?:number;focal?:number};
// Camera orbits the origin. All angles in radians. Off-axis projection keeps
// points on the focus plane fixed as the aperture is sampled.
export function motionCamera(lens:Lens, index=0, count=1){
  const {distance,pitch=0,yaw=0,roll=0,focus=distance,aperture=0,focal=profile.camera.distance}=lens;
  if(![distance,pitch,yaw,roll,focus,aperture,focal].every(Number.isFinite)||
    Math.min(distance,focus,focal)<=0||aperture<0||!Number.isInteger(index)||index<0||
    !Number.isInteger(count)||count<1||count>32||index>=count) throw Error("相机或镜头采样参数无效");
  let phase=.23;
  for(let n=index+1,w=1/3;n>0;n=Math.floor(n/3),w/=3) phase+=(n%3)*w;
  const radius=count===1?0:Math.sqrt((index+.5)/count)*aperture*Math.min(1,count/14);
  const ax=radius*Math.cos(phase*2*Math.PI),ay=radius*Math.sin(phase*2*Math.PI);
  const cp=Math.cos(pitch),sp=Math.sin(pitch),cy=Math.cos(yaw),sy=Math.sin(yaw),cr=Math.cos(roll),sr=Math.sin(roll);
  return (x:number,y:number,z:number)=>{
    const h=x*cy-z*sy,d=x*sy+z*cy,v=cp*y-sp*d,depth=distance-(sp*y+cp*d);
    if(depth<profile.camera.near||depth>profile.camera.far)return null;
    const scale=focal/depth,shift=focal/focus-scale;
    return {x:(cr*h-sr*v)*scale+ax*shift,y:-(sr*h+cr*v)*scale+ay*shift,depth,scale};
  };
}
