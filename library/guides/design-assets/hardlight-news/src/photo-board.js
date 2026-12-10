/* Background-first news shot. No rectangular plates or independent photo slots. */
((api)=>{
 'use strict';
 const schema='hardlight-photo/1';
 const minClear=.40, maxBytes=2_800_000;
 const readText=(value,max)=>{if(typeof value!=='string'||value.length>max||/[\r\n]/.test(value))throw Error('文字过长或包含换行');return value;};
 function cover(iw,ih,w,h,[x,y]){
  const s=Math.max(w/iw,h/ih), sw=w/s,sh=h/s;
  return [(iw-sw)*x,(ih-sh)*y,sw,sh];
 }
 function validate(raw){
  if(!raw||raw.schema!==schema)throw Error('照片背景场景格式错误');
  const {photo,host='linlan',focus=[.5,.5],headline='',caption='',credit=''}=raw;
  if(Object.keys(raw).some(k=>!['schema','photo','host','focus','headline','caption','credit'].includes(k)))throw Error('照片背景模式不接受额外底板或自定义覆盖层');
  if(typeof photo!=='string'||photo.length>maxBytes*4/3+48||!/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i.test(photo))throw Error('只接受嵌入的 JPG、PNG、WebP 照片（最多 2.8 MB）');
  if(!['linlan','zhouheng'].includes(host))throw Error('请选择一位主播');
  if(!Array.isArray(focus)||focus.length!==2||!focus.every(x=>Number.isFinite(x)&&x>=0&&x<=1))throw Error('照片焦点必须在 0 到 1 之间');
  return {schema,photo,host,focus:[...focus],headline:readText(headline,38),caption:readText(caption,46),credit:readText(credit,60)};
 }
 async function prepare(canvas,raw){
  const spec=validate(raw),{focus,headline,caption,credit,host}=spec;
  const doc=canvas.ownerDocument,make=()=>doc.createElement('canvas'),img=new Image();img.src=spec.photo;
  await img.decode();
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>24_000_000)throw Error('照片解码尺寸不受支持');
  const w=720,h=1280,base=make(),overlay=make(),actor=make();
  for(const el of [base,overlay]){el.width=w;el.height=h;}
  const bc=base.getContext('2d',{willReadFrequently:true});
  bc.drawImage(img,...cover(img.naturalWidth,img.naturalHeight,w,h,focus),0,0,w,h);
  const photoMask=bc.getImageData(0,0,w,h).data;
  for(let i=3;i<photoMask.length;i+=4)if(photoMask[i]!==255)throw Error('背景照片裁切后有透明像素');
  const scene=HardlightCast.sceneFor(host),camera=scene.layers.find(n=>n.id==='camera');
  const character=camera.layers[0], center=character.transform.x;
  camera.transform={x:160-center,y:0};camera.pivot=[0,0];
  const engine=Hardlight.create(actor,{...scene,width:320,height:444,layers:[camera],transparent:true});
  // Clip to a fixed actor viewport; its entire footprint is excluded from the guaranteed photo area.
  const r={x:16,y:847,w:312,h:433};
  const tc=overlay.getContext('2d',{willReadFrequently:true});
  function label(str,x,y,size,maxWidth,weight){
   if(!str)return;
   tc.font=weight+' '+size+'px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
   const lines=[];let line='';
   for(const ch of str){
    if(line&&tc.measureText(line+ch).width>maxWidth){lines.push(line);line='';}
    line+=ch;
   }
   if(line)lines.push(line);
   const last=lines.length-1;
   if(last>0&&Array.from(lines[last]).length<4){
    const previous=Array.from(lines[last-1]);
    if(previous.length>6){lines[last]=previous.splice(-3).join('')+lines[last];lines[last-1]=previous.join('');}
   }
   const lineHeight=size*1.21;
   // One soft pool per text group rather than visible dark stripes behind each line.
   const blockWidth=Math.max(...lines.map(line=>tc.measureText(line).width));
   tc.save();tc.translate(x+blockWidth/2,y-size*.31+lineHeight*last/2);tc.scale(blockWidth/2+66,size*1.06+lineHeight*last*.66);
   const g=tc.createRadialGradient(0,0,0,0,0,1);
   g.addColorStop(0,'rgba(11,16,25,.42)');g.addColorStop(.43,'rgba(11,16,25,.27)');g.addColorStop(1,'rgba(11,16,25,0)');
   tc.fillStyle=g;tc.fillRect(-1,-1,2,2);tc.restore();
   for(const [i,line] of lines.entries()){
    const yy=y+lineHeight*i;
    tc.shadowColor='rgba(0,0,0,.92)';tc.shadowBlur=size*.18;tc.shadowOffsetY=2;tc.fillStyle='#fffdf6';
    tc.fillText(line,x,yy);tc.shadowBlur=0;tc.shadowOffsetY=0;tc.shadowColor='transparent';
   }
  }
  label(headline,48,126,52,620,'800');
  label(caption,350,1010,32,320,'700');
  label(credit,356,1231,17,320,'500');
  const alpha=tc.getImageData(0,0,w,h).data;
  let clear=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
   if(!(x>=r.x&&x<r.x+r.w&&y>=r.y&&y<r.y+r.h)&&alpha[(y*w+x)*4+3]===0)clear++;
  const cleanCoverage=clear/(w*h);
  if(cleanCoverage<minClear)throw Error('未遮挡照片面积不足 40%');
  return canvas=>{
   canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');
   return Object.freeze({width:w,height:h,fps:engine.fps,frames:engine.frames,cleanCoverage,
    renderFrame(n){ctx.globalCompositeOperation='copy';ctx.drawImage(base,0,0);ctx.globalCompositeOperation='source-over';
     ctx.drawImage(engine.renderFrame(n),r.x,r.y,r.w,r.h);ctx.drawImage(overlay,0,0);return canvas;},
    setOptions(o){return engine.setOptions(o);}
   });
  };
 }
 function photoFile(file){
  if(!file||file.size>maxBytes)return Promise.reject(Error('照片不能超过 2.8 MB'));
  return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(Error('无法读取照片'));r.readAsDataURL(file);});
 }
 api.HardlightPhoto=Object.freeze({schema,cover,prepare,photoFile});
})(globalThis);
