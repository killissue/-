// Optional, dependency-free SVG drafting helper for existing blueprint references.
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const clamp=x=>Math.max(0,Math.min(1,x)), ease=x=>{x=clamp(x);return x*x*(3-2*x)};
const add=(a,b)=>a.map((n,i)=>n+b[i]), sub=(a,b)=>a.map((n,i)=>n-b[i]);
const dot=(a,b)=>a.reduce((s,n,i)=>s+n*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const xyz=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
const zero=[0,0,0], fmt=x=>Number(x.toFixed(3)), pt=p=>p.map(fmt).join(",");
const project=([x,y,z])=>[x-.65*y,.38*(x+y)-z], camera=[.65,1,.627];
const plen=p=>p.slice(1).reduce((s,v,i)=>s+Math.hypot(...sub(v,p[i])),0);
export function prism(id,label,outline,z0,z1,explode=zero){
  if(!Array.isArray(outline)||outline.length<3||outline.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))||!Number.isFinite(z0)||!Number.isFinite(z1)||z1<=z0)throw Error("invalid prism");
  const area=outline.reduce((a,p,i)=>{const q=outline[(i+1)%outline.length];return a+p[0]*q[1]-p[1]*q[0]},0);
  if(Math.abs(area)<1e-9)throw Error("degenerate footprint");
  const ring=area<0?[...outline].reverse():outline,k=ring.length;
  return {id,label,explode,vertices:[...ring.map(p=>[...p,z0]),...ring.map(p=>[...p,z1])],
    faces:[Array.from({length:k},(_,i)=>k-1-i),Array.from({length:k},(_,i)=>k+i),...ring.map((_,i)=>[i,(i+1)%k,(i+1)%k+k,i+k])]};
}
export function box(id,label,origin,size,explode=zero){
  if(!xyz(origin)||!xyz(size)||size.some(v=>v<=0))throw Error("invalid box");
  const [x,y,z]=origin,[w,d,h]=size;
  return prism(id,label,[[x,y],[x+w,y],[x+w,y+d],[x,y+d]],z,z+h,explode);
}
export function cylinder(id,label,center,r,z0,z1,explode=zero,segments=32){
  if(!Array.isArray(center)||center.length!==2||!center.every(Number.isFinite)||!(r>0)||!Number.isInteger(segments)||segments<8||segments>96)throw Error("invalid cylinder");
  return prism(id,label,Array.from({length:segments},(_,i)=>{const a=i*2*Math.PI/segments;return [center[0]+r*Math.cos(a),center[1]+r*Math.sin(a)]}),z0,z1,explode);
}
export function partAt(part,p){return part.vertices.map(v=>add(v,(part.explode??zero).map(x=>x*p)))}
export function measure(a,b){if(!xyz(a)||!xyz(b))throw Error("invalid dimension");return Math.hypot(...sub(a,b))}
export function motionAt(t, timing={}){
  if(!Number.isFinite(t))throw Error("seconds must be finite");
  const c={drawStart:.2,drawDuration:1.6,explodeStart:2.2,explodeDuration:1.2,returnStart:4.3,returnDuration:1.2,annotateStart:1.7,annotateDuration:.4,...timing};
  if(Object.values(c).some(x=>!Number.isFinite(x)||x<0)||[c.drawDuration,c.explodeDuration,c.returnDuration,c.annotateDuration].some(x=>x<=0)||c.returnStart<c.explodeStart+c.explodeDuration)throw Error("invalid timing");
  return {draft:clamp((t-c.drawStart)/c.drawDuration),explode:ease((t-c.explodeStart)/c.explodeDuration)*(1-ease((t-c.returnStart)/c.returnDuration)),annotate:ease((t-c.annotateStart)/c.annotateDuration)};
}
function check(scene){
  if(!scene||!Array.isArray(scene.parts)||!scene.parts.length||scene.parts.length>8||!Array.isArray(scene.measurement?.points)||scene.measurement.points.length!==2)throw Error("invalid scene");
  const ids=new Set;
  for(const p of scene.parts){
    if(!p.id||ids.has(p.id)||!xyz(p.explode??zero)||!Array.isArray(p.vertices)||p.vertices.length<4||p.vertices.length>192||p.vertices.some(v=>!xyz(v))||!Array.isArray(p.faces)||p.faces.some(f=>!Array.isArray(f)||f.length<3||f.some(i=>!Number.isInteger(i)||!p.vertices[i])))throw Error("invalid part");
    ids.add(p.id);
  }
  if(scene.measurement.part_id&&!ids.has(scene.measurement.part_id))throw Error("dimension part is missing");
  if(measure(...scene.measurement.points)<=0)throw Error("dimension must be positive");
}
export function renderBlueprint(scene,t,{width=1280,height=720,mode="draft",timing={}}={}){
  check(scene);
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<320||height<320||width>7680||height>7680||width/height<.54||!["draft","wire"].includes(mode))throw Error("invalid view");
  const m=motionAt(t,timing), W=720*width/height, horizontal=W>=1000, ink="#e9f4ff", blue="#1b426c";
  const field={x:horizontal?42:24,y:111,w:horizontal?W*.71-28:W-48,h:horizontal?470:300};
  const explodePoses=[0,1];
  const partPoints=scene.parts.flatMap(p=>explodePoses.flatMap(pose=>partAt(p,pose)));
  const measured=scene.parts.find(p=>p.id===scene.measurement.part_id);
  const measurePoints=explodePoses.flatMap(pose=>{
    const shift=(measured?.explode??zero).map(x=>x*pose);
    return scene.measurement.points.map(pt=>add(pt,shift));
  });
  const projected=partPoints.concat(measurePoints).map(project);
  const calloutPad=[[28,0],[-28,0],[0,22],[0,-22],[22,-16]];
  const points=projected.concat(projected.flatMap(p=>calloutPad.map(([dx,dy])=>[p[0]+dx,p[1]+dy])));
  const lo=[Math.min(...points.map(p=>p[0])),Math.min(...points.map(p=>p[1]))],hi=[Math.max(...points.map(p=>p[0])),Math.max(...points.map(p=>p[1]))];
  const scale=Math.min((field.w-80)/(hi[0]-lo[0]||1),(field.h-80)/(hi[1]-lo[1]||1));
  const pos=v=>project(v).map((x,i)=>(i?field.y+field.h/2:field.x+field.w/2)+(x-(lo[i]+hi[i])/2)*scale);
  const out=[];
  const text=(x,y,s,a="")=>'<text x="'+fmt(x)+'" y="'+fmt(y)+'" '+a+'>'+esc(s)+'</text>';
  const line=(a,b,style="")=>'<path d="M'+pt(a)+' L'+pt(b)+'" fill="none" '+style+'/>';
  const path=(p,progress,attrs)=>{
    if(progress<=0)return "";
    const length=plen(p);
    return '<path d="M'+p.map(pt).join(" L")+'" '+attrs+(progress<1?' stroke-dasharray="'+fmt(length)+' '+fmt(length)+'" stroke-dashoffset="'+fmt(length*(1-progress))+'"':"")+'/>';
  };
  out.push('<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+W+' 720"><defs><pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#a6c8e4" opacity=".16" stroke-width=".7"/></pattern><pattern id="hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V9" stroke="#b3d5f2" opacity=".28" stroke-width=".9"/></pattern><linearGradient id="paper" x2="1" y2="1"><stop stop-color="#215482"/><stop offset="1" stop-color="#122e53"/></linearGradient></defs><rect width="100%" height="100%" fill="#111b29"/><rect x="13" y="13" width="'+(W-26)+'" height="694" fill="url(#paper)"/><rect x="13" y="13" width="'+(W-26)+'" height="694" fill="url(#grid)"/><rect x="24" y="24" width="'+(W-48)+'" height="672" fill="none" stroke="'+ink+'" opacity=".65"/><g fill="'+ink+'" font-family="DejaVu Sans Mono,monospace">');
  out.push(text(40,53,"FORMA / DESIGN STUDY",'font-size="12" letter-spacing="2" opacity=".7"'),text(40,87,scene.title,'font-size="'+(horizontal?26:20)+'" font-weight="700"'),line([36,101],[W-36,101],'stroke="'+ink+'" opacity=".5"'));
  const cx=field.x+field.w/2,cy=field.y+field.h/2;
  out.push(line([field.x+8,cy],[field.x+field.w-8,cy],'stroke="'+ink+'" opacity=".24" stroke-dasharray="15 5 3 5"'),line([cx,field.y+6],[cx,field.y+field.h-6],'stroke="'+ink+'" opacity=".24" stroke-dasharray="15 5 3 5"'));
  const parts=scene.parts.map((part,i)=>({part,i,v:partAt(part,m.explode)}));
  const faces=parts.flatMap(({part,i,v})=>part.faces.map(f=>{
    const verts=f.map(j=>v[j]), normal=cross(sub(verts[1],verts[0]),sub(verts[2],verts[0]));
    return {verts,i,normal,depth:verts.reduce((s,p)=>s+dot(p,camera),0)/verts.length};
  })).sort((a,b)=>a.depth-b.depth);
  out.push('<g stroke-linejoin="round" stroke-linecap="round">');
  for(const f of faces){
    if(mode==="draft"&&dot(f.normal,camera)<=1e-8)continue;
    const progress=clamp(m.draft*1.25-f.i*.25/Math.max(1,parts.length-1));
    const p=f.verts.map(pos);p.push(p[0]);
    const fill=mode==="draft"&&progress>=1?blue:"none";
    out.push(path(p,progress,'fill="'+fill+'" stroke="'+ink+'" stroke-width="'+(mode==="wire"?1:1.7)+'" opacity="'+(mode==="wire"?.48:1)+'"'));
    if(mode==="draft"&&progress>=1&&f.normal[2]>0)out.push('<polygon points="'+p.map(pt).join(" ")+'" fill="url(#hatch)"/>');
  }
  out.push("</g>");
  if(mode==="draft"){
    out.push('<g opacity="'+fmt(m.annotate)+'">');
    const measured=scene.parts.find(p=>p.id===scene.measurement.part_id), shift=(measured?.explode??zero).map(x=>x*m.explode);
    const [a,b]=scene.measurement.points.map(p=>pos(add(p,shift))), delta=sub(b,a), projectedLength=Math.hypot(...delta);
    if(projectedLength>1e-6){
      const direction=delta.map(x=>x/projectedLength), normal=[-direction[1],direction[0]];
      const push=normal.map(x=>x*24), da=add(a,push), db=add(b,push);
      for(const [source,target] of [[a,da],[b,db]]) {
        out.push(line(source,add(target,normal.map(x=>x*7)),'stroke="'+ink+'" stroke-width=".7" opacity=".8"'));
        const v=add(direction,normal).map(x=>x*4);
        out.push(line(sub(target,v),add(target,v),'stroke="'+ink+'" stroke-width="1.4"'));
      }
      const mid=add(da,db).map((x,i)=>x/2+normal[i]*13);
      out.push(line(da,db,'stroke="'+ink+'"'),text(mid[0],mid[1],fmt(measure(...scene.measurement.points))+" "+(scene.measurement.unit??"mm"),'font-size="13" text-anchor="middle" paint-order="stroke" stroke="'+blue+'" stroke-width="4"'));
    }
    const px=horizontal?W*.72:42, py=horizontal?148:438, step=horizontal?36:20;
    out.push(text(px,py,"PARTS / COMPONENTS",'font-size="12" opacity=".7" letter-spacing="1"'));
    parts.forEach(({part,i,v})=>{
      const y=py+27+i*step;
      if(m.explode>.2){
        const projected=v.map(pos), near=projected.reduce((a,b)=>a[0]>b[0]?a:b), marker=[near[0]+19,near[1]-12];
        out.push(line(near,marker,'stroke="'+ink+'" stroke-width=".8" opacity=".8"'),'<circle cx="'+fmt(marker[0])+'" cy="'+fmt(marker[1])+'" r="9" fill="'+blue+'" stroke="'+ink+'"/>',text(marker[0],marker[1]+4,i+1,'font-size="11" text-anchor="middle"'));
      }
      out.push('<circle cx="'+fmt(px+9)+'" cy="'+fmt(y-4)+'" r="9" fill="'+blue+'" stroke="'+ink+'"/>',text(px+9,y,i+1,'font-size="11" text-anchor="middle"'),text(px+25,y,part.label,'font-size="12"'));
    });
    out.push("</g>");
  }
  out.push(line([36,633],[W-36,633],'stroke="'+ink+'" opacity=".5"'),text(40,658,mode==="wire"?"STUDY / WIREFRAME":m.explode>.1?"FIG. 02 / EXPLODED":"FIG. 01 / ASSEMBLED",'font-size="13"'),text(40,680,"ILLUSTRATIVE / NOT FOR MANUFACTURE",'font-size="10" opacity=".7"'));
  if(horizontal)out.push(text(W-40,657,"AXONOMETRIC / "+(scene.sheet??"01"),'font-size="12" text-anchor="end" opacity=".8"'));
  return out.join("")+"</g></svg>";
}
