(()=>{
 const $=id=>document.getElementById(id),cv=$('frame'),initial=structuredClone(HardlightScene);
 const capture=new URLSearchParams(location.search).has('capture');
 if(capture)document.body.classList.add('capture');
 let data=initial,engine=Hardlight.create(cv,initial),frame=0,playing=!capture&&!matchMedia('(prefers-reduced-motion: reduce)').matches,origin=0,last=-1;
 const download=(blob,name)=>{const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1200);};
 function paint(n){
  frame=Math.max(0,Math.min(engine.frames-1,Math.round(n)));
  engine.renderFrame(frame);last=frame;
  if(capture)return;
  $('seek').value=frame;
  $('counter').textContent=(frame/engine.fps).toFixed(2)+' s   /   帧 '+(frame+1)+' / '+engine.frames;
 }
 function run(on){playing=on;origin=performance.now()-frame*1000/engine.fps;$('play').textContent=on?'暂停':'播放';}
 function configure(){
  $('seek').max=engine.frames-1;$('meta').textContent=engine.width+' × '+engine.height+' / '+engine.fps+' fps';
  engine.setOptions({lighting:$('light').checked,grain:$('grain').checked,lightGain:Number($('gain').value)});
  $('lightValue').textContent=Math.round(Number($('gain').value)*100)+'%';paint(frame);
 }
 function replace(d){
  const next=Hardlight.create(cv,d); // Engine validates scene before touching the existing canvas.
  engine=next;data=d;frame=0;run(false);configure();
 }
 $('play').onclick=()=>run(!playing);
 $('seek').oninput=e=>{run(false);paint(Number(e.target.value));};
 $('prev').onclick=()=>{run(false);paint(frame-1);};
 $('next').onclick=()=>{run(false);paint(frame+1);};
 $('scan').onclick=()=>{run(false);paint(Math.floor(engine.fps*2.22));};
 $('dark').onclick=()=>{$('light').checked=!$('light').checked;configure();};
 for(const id of ['light','grain','gain'])$(id).oninput=configure;
 $('still').onclick=()=>{run(false);cv.toBlob(blob=>download(blob,'hardlight-frame-'+String(frame).padStart(4,'0')+'.png'));};
 $('json').onclick=()=>download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'hardlight-scene.json');
 $('open').onchange=async e=>{
  const input=e.target, f=input.files[0];try{
   if(!f)return;if(f.size>4*1024*1024)throw Error('场景文件不能超过 4 MB。');
   replace(JSON.parse(await f.text()));$('cast').selectedIndex=-1;$('error').textContent='';
  }catch(err){$('error').textContent='无法导入：'+err.message;}finally{input.value='';}
 };
 $('reset').onclick=()=>{replace(initial);$('cast').value='both';$('error').textContent='';};
 $('cast').onchange=e=>{replace(HardlightCast.sceneFor(e.target.value));$('error').textContent='';};
 configure();run(playing);
 window.hardlightPreview={setScene:replace,renderFrame:n=>{if(!capture)run(false);paint(n);return cv;},setOptions:o=>{engine.setOptions(o);paint(frame);},metadata:()=>({frames:engine.frames,fps:engine.fps,width:engine.width,height:engine.height})};
 if(!capture){
  const tick=now=>{if(playing){const n=Math.floor((now-origin)*engine.fps/1000)%engine.frames;if(n>=0&&n!==last)paint(n);} requestAnimationFrame(tick);};
  requestAnimationFrame(tick);
 }
})();
