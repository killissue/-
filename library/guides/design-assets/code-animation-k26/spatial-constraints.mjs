// Independent normalized hinge dynamics. Caller supplies moments, inertia,
// initial state and angular stops; no knowledge of the actor or the scene.
export function integrateHinge({fps,duration,substeps=12,inertia,minAngle=-Infinity,maxAngle=Infinity,initialAngle=0,initialOmega=0,torque}){
 if(![fps,duration,inertia,initialAngle,initialOmega].every(Number.isFinite)||fps<=0||duration<=0||inertia<=0||!Number.isInteger(fps*duration)||!Number.isInteger(substeps)||substeps<1||substeps>128||minAngle>maxAngle||initialAngle<minAngle||initialAngle>maxAngle||typeof torque!=='function')throw RangeError('hinge parameters');
 const dt=1/(fps*substeps),frames=[];let angle=initialAngle,omega=initialOmega;
 for(let i=0;i<=duration*fps*substeps;i++){
  if(i%substeps===0)frames.push({angle,omega});
  if(i===duration*fps*substeps)break;
  const moment=torque({time:i*dt,angle,omega});
  if(!Number.isFinite(moment))throw RangeError('nonfinite torque');
  omega+=moment/inertia*dt;angle+=omega*dt;
  if(angle<minAngle){angle=minAngle;omega=Math.max(0,omega);}
  if(angle>maxAngle){angle=maxAngle;omega=Math.min(0,omega);}
 }
 return frames;
}
// Minimum sampled mesh vertex signed distance to one or more oriented boxes.
// Box coordinates are local to frame (a moving prop can be the frame).
// Positive = separated, zero = touched, negative = penetration. This is not a
// triangle or continuous collision solver and assumes actual geometry updated.
export function minimumBoxClearance(T,object,frame,boxes){
 if(!boxes.length)throw RangeError('at least one collider');
 for(const box of boxes)if(box.center.length!==3||box.half.length!==3||![...box.center,...box.half].every(Number.isFinite)||box.half.some(x=>x<=0))throw RangeError('invalid collider');
 object.updateWorldMatrix(true,true);frame.updateWorldMatrix(true,false);
 const inverse=frame.matrixWorld.clone().invert(),v=new T.Vector3();let min=Infinity;
 object.traverse(o=>{if(!o.isMesh)return;const a=o.geometry.attributes.position,m=inverse.clone().multiply(o.matrixWorld);
  for(let i=0;i<a.count;i++){
   v.fromBufferAttribute(a,i).applyMatrix4(m);
   for(const {center:c,half:h} of boxes){
    const x=Math.abs(v.x-c[0])-h[0],y=Math.abs(v.y-c[1])-h[1],z=Math.abs(v.z-c[2])-h[2];
    min=Math.min(min,Math.hypot(Math.max(x,0),Math.max(y,0),Math.max(z,0))+Math.min(Math.max(x,y,z),0));
   }
  }
 });
 if(!Number.isFinite(min))throw Error('no mesh vertices');
 return min;
}
