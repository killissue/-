/** Default animated public sign figure. Three.js is supplied by the host; no
 * renderer, browser globals, lights, camera or Scene are created by this entry. */
export const publicSignFigureMode='spatial-flat';
export function createPublicSignFigure(T,{light='#27a06a',shade='#197352',style='flat'}={}){
 if(!['flat','lit'].includes(style))throw new RangeError('Unknown public figure style: '+style);
 const group=new T.Group(); group.name='public-sign-figure';group.visible=false;
 const geometries=new Set(),materials=new Set();
 const p=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),up=p(0,1,0);
 const flat=new T.ShaderMaterial({
  uniforms:{bright:{value:new T.Color(light)},shade:{value:new T.Color(shade)}},
  vertexShader:`varying vec3 vN;
   void main(){vN=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
  fragmentShader:`uniform vec3 bright;uniform vec3 shade;varying vec3 vN;
   void main(){float band=step(.32,dot(normalize(vN),normalize(vec3(-.53,.67,.62))));
    gl_FragColor=vec4(mix(shade,bright,band),1.0);
    #include <colorspace_fragment>
   }`,toneMapped:false
 });
 const lit=new T.MeshStandardMaterial({color:light,roughness:.48});
 const pupil=new T.MeshBasicMaterial({color:'#285345',toneMapped:false});
 for(const m of [flat,lit,pupil])materials.add(m);
 const painted=[];
 function mesh(geometry,mat,parent=group){
  geometries.add(geometry);
  const obj=new T.Mesh(geometry,mat??flat);
  if(!mat)painted.push(obj);
  parent.add(obj);return obj;
 }
 const globe=new T.SphereGeometry(1,28,18);
 const ball=(sx,sy,sz,mat,parent)=>{
  const obj=mesh(globe,mat,parent);obj.scale.set(sx,sy,sz);return obj;
 };
 const torso=ball(.211,.343,.132),pelvis=ball(.171,.119,.125),neck=ball(.069,.111,.058),head=ball(.132,.139,.129);
 const eyes=new T.Group();group.add(eyes);
 for(const side of [-1,1])ball(.010,.010,.004,pupil,eyes).position.set(side*.040,.006,.124);

 function skin(radius){
  const radial=12,steps=16,verts=new Float32Array((steps+1)*radial*3),indices=[];
  for(let i=0;i<steps;i++)for(let j=0;j<radial;j++){
   const a=i*radial+j,b=i*radial+(j+1)%radial;indices.push(a,b,a+radial,b,b+radial,a+radial);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(verts,3).setUsage(T.DynamicDrawUsage));geo.setIndex(indices);
  const obj=mesh(geo);obj.frustumCulled=false;
  const a=ball(radius*.91,radius*.91,radius*.91),b=ball(radius*.75,radius*.75,radius*.75);
  return (chain,bow)=>{
   const A=chain.from,B=chain.joint,C=chain.end,n=chain.bend??p(.35,-.1,.5);
   const k1=A.clone().lerp(B,.49).addScaledVector(n,bow);
   const k2=B.clone().lerp(C,.56).addScaledVector(n,-bow*.55);
   const curve=new T.CatmullRomCurve3([A,k1,B,k2,C],false,'centripetal');
   const frames=curve.computeFrenetFrames(steps,false),v=p();
   for(let i=0;i<=steps;i++){
    const u=i/steps,center=curve.getPointAt(u),rad=radius*(1-.31*u+.06*Math.sin(u*Math.PI));
    for(let j=0;j<radial;j++){
     const theta=Math.PI*2*j/radial;
     v.copy(center).addScaledVector(frames.normals[i],rad*Math.cos(theta)).addScaledVector(frames.binormals[i],rad*Math.sin(theta));
     v.toArray(verts,(i*radial+j)*3);
    }
   }
   geo.attributes.position.needsUpdate=true;geo.computeVertexNormals();
   a.position.copy(A);b.position.copy(C);
  };
 }
 const legs={N:skin(.075),F:skin(.074)},arms={N:skin(.066),F:skin(.065)},feet={};
 for(const s of ['N','F']){
  const f=feet[s]=new T.Group();group.add(f);
  ball(.072,.052,.132,undefined,f).position.set(0,.052,.025);
 }
 let disposed=false;
 const check=()=>{if(disposed)throw new Error('Public figure already disposed');};
 function setStyle(value){
  check();
  if(!['flat','lit'].includes(value))throw new RangeError('Unknown public figure style: '+value);
  for(const mesh of painted)mesh.material=value==='flat'?flat:lit;
 }
 setStyle(style);
 /** All pose vectors are in group-local 3D space. Flat changes material only. */
 function apply(pose,{softBend=1}={}){
  check();
  if(!Number.isFinite(softBend)||softBend<0||softBend>1)throw new RangeError('softBend must be in [0,1]');
  pelvis.position.copy(pose.root);pelvis.rotation.y=pose.turn;
  torso.position.copy(pose.root).lerp(pose.shoulder,.56);
  torso.quaternion.setFromUnitVectors(up,pose.shoulder.clone().sub(pose.root).normalize());
  torso.rotateY(pose.chestYaw);
  neck.position.copy(pose.neck);
  head.position.copy(pose.head);head.rotation.y=pose.headYaw;
  eyes.position.copy(pose.head);eyes.rotation.set(0,pose.headYaw,0);
  eyes.rotateX(pose.headPitch??0);
  for(const s of ['N','F']){
   const leg=pose.legs[s],arm=pose.arms[s];
   legs[s](leg,.012*softBend);arms[s](arm,(arm.bow??0)*softBend);
   feet[s].position.copy(leg.sole);feet[s].rotation.set(0,leg.heading,0);feet[s].rotateX(leg.pitch??0);
  }
  group.visible=true;
  return group;
 }
 function dispose(){
  if(disposed)return;
  disposed=true;group.removeFromParent();
  for(const geo of geometries)geo.dispose();
  for(const mat of materials)mat.dispose();
  group.clear();
 }
 return Object.freeze({group,apply,setStyle,dispose});
}
