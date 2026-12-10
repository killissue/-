// Hardlight 0.3 — data-driven, deterministic 2D pose and compositing.
((api)=>{
 'use strict';
 const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(max,n));
 const modes=new Set(['source-over','screen','multiply','overlay','lighter']);
 const easing={linear:t=>t,smooth:t=>t*t*(3-2*t),hold:t=>t>=1?1:0,out:t=>1-(1-t)**3};
 const rgb=/^#[\da-f]{6}$/i;
 const fields=new Set(['x','y','rotation','sx','sy','opacity']);
 const scalar=(x,name)=>{if(!Number.isFinite(x))throw TypeError(name+' must be finite');return x;};
 const int=(x,min,max,name)=>{if(!Number.isInteger(x)||x<min||x>max)throw RangeError(name);return x;};
 const pairs=(v,n)=>{if(!Array.isArray(v)||v.length!==2)throw TypeError(n);return v.map((x)=>scalar(x,n));};
 const validColor=value=>{if(typeof value!=='string'||!rgb.test(value))throw TypeError('Expected #RRGGBB');return value;};
 function compileTrack(keys,duration,name){
  if(!Array.isArray(keys)||!keys.length||keys.length>400)throw TypeError('Invalid keyframes '+name);
  let prev=-1;
  return keys.map(row=>{
   if(!Array.isArray(row)||row.length<2||row.length>3)throw TypeError('Invalid keyframe '+name);
   const [t,v,e='smooth']=row;scalar(t,name);scalar(v,name);
   if(t<0||t>duration||t<=prev||!Object.hasOwn(easing,e))throw RangeError('Invalid keyframe order/time/ease: '+name);
   prev=t;return [t,v,e];
  });
 }
 function sample(keys,t){
  if(t<=keys[0][0])return keys[0][1];if(t>=keys.at(-1)[0])return keys.at(-1)[1];
  let a=0,b=keys.length-1;
  while(b-a>1){const m=(a+b)>>1;if(keys[m][0]<=t)a=m;else b=m;}
  const [ta,va,e]=keys[a],[tb,vb]=keys[b];return va+(vb-va)*easing[e]((t-ta)/(tb-ta));
 }
 function create(canvas,input){
  const scene=structuredClone(input),{width,height,fps,frames}=scene;
  if(scene.schema!=='hardlight/1')throw TypeError('Invalid scene schema');
  int(width,16,4096,'width');int(height,16,4096,'height');int(fps,1,120,'fps');int(frames,1,14400,'frames');
  const duration=frames/fps;
  validColor(scene.background);
  if(scene.transparent!==undefined&&typeof scene.transparent!=='boolean')throw TypeError('transparent');
  if(!Array.isArray(scene.layers))throw TypeError('layers');
  const ids=new Set(), cache=new Map(), nodes=new Map();let count=0;
  const path=d=>{if(typeof d!=='string'||!d.trim()||d.length>16000)throw TypeError('Invalid path');if(!cache.has(d))cache.set(d,new Path2D(d));return cache.get(d);};
  const compile=(node,depth)=>{
   if(++count>600||depth>12||!node||typeof node!=='object')throw RangeError('layer limit');
   if(typeof node.id!=='string'||!node.id.length||ids.has(node.id))throw TypeError('Duplicate or invalid layer id: '+node.id);
   ids.add(node.id);
   if(!['group','shape','light'].includes(node.type))throw TypeError('Unknown layer type: '+node.type);
   const defaults={x:0,y:0,rotation:0,sx:1,sy:1,opacity:1};
   for(const [k,v] of Object.entries(node.transform??{})){if(!fields.has(k))throw TypeError('Unknown transform: '+k);defaults[k]=scalar(v,k);}
   const tracks=[];
   for(const [k,v] of Object.entries(node.tracks??{})){
    if(!fields.has(k))throw TypeError('Unknown track: '+k);
    const keys=compileTrack(v,duration,node.id+'.'+k);
    if(keys.every(row=>row[1]===keys[0][1]))defaults[k]=keys[0][1];
    else tracks.push([k,keys]);
   }
   const space=node.space??'local';if(!['local','stage'].includes(space))throw TypeError('space');
   const mask=node.mask?path(node.mask):null, pivot=pairs(node.pivot??[0,0],'pivot');
   const anchors=new Map(Object.entries(node.anchors??{}).map(([key,value])=>[key,pairs(value,'anchor '+node.id+'.'+key)]));
   if(node.bind!==undefined&&(node.type!=='light'||!node.bind||typeof node.bind!=='object'||!node.bind.from))
    throw TypeError('Only lights can bind to a named anchor: '+node.id);
   const state={...node,mask,tracks,pivot,space,anchors,p:{...defaults},world:null,
    passthrough:!defaults.x&&!defaults.y&&!defaults.rotation&&defaults.sx===1&&defaults.sy===1&&tracks.every(([k])=>k==='opacity')};
   nodes.set(node.id,state);
   const mode=node.blend??'source-over';if(!modes.has(mode))throw TypeError('Unknown blend '+mode);
   if(node.type==='group'){if(!Array.isArray(node.layers))throw TypeError('Group layers');return Object.assign(state,{mode,children:node.layers.map(n=>compile(n,depth+1))});}
   validColor(node.color);if(node.stroke)validColor(node.stroke);
   const lineWidth=scalar(node.lineWidth??1,'lineWidth');if(lineWidth<0)throw RangeError('lineWidth');
   const grain=scalar(node.grain??0,'grain');
   return Object.assign(state,{geometry:path(node.d),mode,lineWidth,grain:clamp(grain)});
  };
  const roots=scene.layers.map(n=>compile(n,0));
  const links=[];
  const anchor=(ref,name)=>{
   const n=ref&&nodes.get(ref.layer);
   if(!n||n.bind!==undefined||!n.anchors.has(ref.anchor))throw TypeError('Invalid anchor reference: '+name);
   return n.anchors.get(ref.anchor);
  };
  for(const n of nodes.values())for(const [key,point] of n.anchors)n.anchors.set(key,{node:n,point,at:null});
  for(const n of nodes.values())if(n.bind!==undefined){
   const {from,to,fitLength}=n.bind;
   if(fitLength!==undefined&&(!to||!Number.isFinite(fitLength)||fitLength<=0))throw RangeError('fitLength requires an aim anchor: '+n.id);
   n.link={from:anchor(from,n.id+'.from'),to:to?anchor(to,n.id+'.to'):null,fitLength};
   links.push(n);
  }
  let seed=scene.seed===undefined?241:(int(scene.seed,1,2147483647,'seed')>>>0);
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas context unavailable');
  if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
  // A single fixed texture tile; never randomize frame to frame.
  const tile=canvas.ownerDocument.createElement('canvas');tile.width=110;tile.height=110;
  const tctx=tile.getContext('2d');const data=tctx.createImageData(110,110);
  for(let i=0;i<data.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const n=(seed>>>16)%256;data.data[i]=n;data.data[i+1]=n;data.data[i+2]=n;data.data[i+3]=(seed>>>24)%125;}
  tctx.putImageData(data,0,0);const grainPattern=ctx.createPattern(tile,'repeat');
  const opts={lighting:true,grain:true,lightGain:1};
  const identity=new DOMMatrix();
  const matrix=(base,n)=>{
   if(n.passthrough)return base; // Most painted cuts have no local motion.
   const {x,y,rotation,sx,sy}=n.p,[px,py]=n.pivot;
   return base.translate(px+x,py+y).rotate(rotation).scale(sx,sy).translate(-px,-py);
  };
  const xy=p=>[p.x,p.y];
  let solved=-1;
  function walk(n,parent,t){
   for(const [k,v] of n.tracks)n.p[k]=sample(v,t);
   n.world=matrix(n.space==='stage'?identity:parent,n);
   for(const a of n.anchors.values())a.at=null;
   if(n.children)for(const ch of n.children)walk(ch,n.world,t);
  }
  function locate(ref){
   return ref.at??=(ref.node.world.transformPoint({x:ref.point[0],y:ref.point[1]}));
  }
  function poseFrame(frame){
   int(frame,0,frames-1,'frame outside timeline');
   if(frame===solved)return; // Same-frame preview, inspection and option toggles reuse this pose.
   const t=frame/fps;
   for(const n of roots)walk(n,identity,t);
   for(const n of links){
    const source=n.link.from,f=locate(source),world=source.node.world;
    const target=n.link.to?locate(n.link.to):null;
    const dx=target?target.x-f.x:0,dy=target?target.y-f.y:0,length=Math.hypot(dx,dy);
    const xp=Math.hypot(world.a,world.b),yp=Math.hypot(world.c,world.d);
    n.bound=null;
    if(xp&&yp&&(!target||length)){
     const base=target?identity.translate(f.x,f.y).rotate(Math.atan2(dy,dx)*180/Math.PI)
      .scale(n.link.fitLength?length/n.link.fitLength:xp,yp)
      :new DOMMatrix([world.a,world.b,world.c,world.d,f.x,f.y]);
     n.bound=matrix(base,n);
    }
   }
   solved=frame;
  }
  function visit(n,parentMatrix){
   if(n.type==='light'&&!opts.lighting)return;
   const {p,world}=n,binding=n.link?n.bound:undefined;
   const alpha=clamp(p.opacity)*(n.type==='light'?opts.lightGain:1);
   if(alpha<=0||(n.link&&!binding))return;
   ctx.save();
   // A receiver mask lives in the parent layer, even when the light starts
   // at another layer’s anchor. Set it before changing coordinate space.
   if(n.mask&&(n.type==='light'||n.space==='stage'))ctx.clip(n.mask);
   const drawn=binding??world;
   if(drawn!==parentMatrix)ctx.setTransform(drawn);
   if(n.space!=='stage'&&n.type!=='light'&&n.mask)ctx.clip(n.mask);
   ctx.globalAlpha*=clamp(alpha);
   ctx.globalCompositeOperation=n.mode;
   if(n.type==='group'){for(const ch of n.children)visit(ch,drawn);}
   else{
    ctx.fillStyle=n.color;ctx.fill(n.geometry);
    if(n.stroke&&n.lineWidth>0){ctx.strokeStyle=n.stroke;ctx.lineWidth=n.lineWidth;ctx.stroke(n.geometry);}
    if(opts.grain&&n.grain>0&&grainPattern){
     ctx.save();ctx.clip(n.geometry);ctx.fillStyle=grainPattern;ctx.globalCompositeOperation='overlay';ctx.globalAlpha*=n.grain;
     ctx.fillRect(-width*2,-height*2,width*5,height*5);ctx.restore();
    }
   }
   ctx.restore();
  }
  function renderFrame(frame){
   poseFrame(frame);
   ctx.save();ctx.resetTransform();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
   if(scene.transparent)ctx.clearRect(0,0,width,height);
   else{ctx.fillStyle=scene.background;ctx.fillRect(0,0,width,height);}
   for(const n of roots)visit(n,identity);
   ctx.restore();return canvas;
  }
  function setOptions(next={}){
   const patch={};
   for(const key of ['lighting','grain'])if(key in next){if(typeof next[key]!=='boolean')throw TypeError(key);patch[key]=next[key];}
   if('lightGain'in next)patch.lightGain=clamp(scalar(next.lightGain,'lightGain'),0,2);
   Object.assign(opts,patch);
   return {...opts};
  }
  return Object.freeze({width,height,fps,frames,duration,renderFrame,setOptions,
   getAnchor(frame,layer,name){
    const ref=anchor({layer,anchor:name},layer+'.'+name);
    poseFrame(frame);return xy(locate(ref));
   },
   getLightBinding(frame,id){
    poseFrame(frame);const node=nodes.get(id);
    if(!node?.link)return null;
    const {from,to,fitLength}=node.link,m=node.bound;
    const info={from:xy(locate(from)),to:to?xy(locate(to)):null,visible:!!m};
    if(m){info.origin=xy(m.transformPoint({x:0,y:0}));info.tip=fitLength?xy(m.transformPoint({x:fitLength,y:0})):null;}
    return info;
   },
   captureFrame:n=>renderFrame(n).toDataURL('image/png')});
 }
 api.Hardlight=Object.freeze({create,sample,version:'0.3.0'});
})(globalThis);
