import {existsSync,readFileSync,renameSync,rmSync,mkdtempSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';
import assert from 'node:assert/strict';
const [base,person,out,text,settings]=process.argv.slice(2);
if(!base||!person||!out||process.argv.length>7||!out.toLowerCase().endsWith('.mp4'))throw Error('用法：node compose-news.mjs 底片.mp4 人物.mov 输出.mp4 [字幕透明轨.mov 或 -] [布局.json]');
const target=resolve(out);if(existsSync(target))throw Error('不会覆盖已有文件：'+target);
const layout=JSON.parse(readFileSync(settings?resolve(settings):new URL('./news-layout.json',import.meta.url),'utf8'));
const checkInt=n=>Number.isSafeInteger(n)&&n>=0&&n<=4096&&n%2===0;
const {canvas,presenter,captions}=layout;const W=canvas.width,H=canvas.height;
if(layout.schema!=='hardlight-news-layout/1'||![W,H].every(checkInt)||W<16||H<16)throw Error('无效画布');
for(const q of [presenter,captions])if(![q.x,q.y,q.width,q.height].every(checkInt)||q.width<16||q.height<16||q.x+q.width>W||q.y+q.height>H)throw Error('无效图层位置或尺寸（须为偶数且不越界）');
if(presenter.x+presenter.width>captions.x)throw Error('人物与右侧文字区域重叠');
function exec(bin,args){const r=spawnSync(bin,args,{encoding:'utf8'});if(r.error||r.status!==0)throw Error(r.error?.message||r.stderr||bin+' failed');return r.stdout;}
function probe(p){const j=JSON.parse(exec('ffprobe',['-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=width,height,pix_fmt,r_frame_rate,nb_read_frames','-of','json',resolve(p)]));const v=j.streams[0];if(!v||!Number(v.nb_read_frames))throw Error('找不到视频帧：'+p);return v;}
const bg=probe(base);if(bg.width!==W||bg.height!==H)throw Error('底片须已等于画布尺寸；不自动缩放、裁切或改帧率');
for(const p of [person,...(text&&text!=='-'?[text]:[])]){
 const a=probe(p);if(!/^(argb|rgba|abgr|bgra|yuva|gbrap)/.test(a.pix_fmt))throw Error('前景不是带透明通道的素材，建议导出 ARGB MOV：'+p);
 if(a.r_frame_rate!==bg.r_frame_rate||a.nb_read_frames!==bg.nb_read_frames)throw Error('底片、人物与字幕轨须同帧率、同帧数：'+p);
}
const args=['-nostdin','-v','error','-xerror','-filter_complex_threads','2','-i',resolve(base),'-i',resolve(person)];
const layer=(n,prefix,q)=>`[${n}:v]format=argb,scale=${q.width}:${q.height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${q.width}:${q.height}:(ow-iw)/2:oh-ih:color=black@0,setsar=1[${prefix}]`;
let filter=layer(1,'who',presenter)+`;[0:v][who]overlay=${presenter.x}:${presenter.y}:shortest=1[out]`;
if(text&&text!=='-'){
 args.push('-i',resolve(text));filter+=`;${layer(2,'text',captions)};[out][text]overlay=${captions.x}:${captions.y}:shortest=1[v]`;
}
const tmp=mkdtempSync(join(dirname(target),'.hardlight-'));const candidate=join(tmp,'output.mp4');
try{
 exec('ffmpeg',[...args,'-filter_complex',filter,'-map',text&&text!=='-'?'[v]':'[out]','-map','0:a?','-c:a','copy','-c:v','libx264','-pix_fmt','yuv420p','-preset','fast','-crf','17','-movflags','+faststart',candidate]);
 const proof=probe(candidate);assert.equal(proof.nb_read_frames,bg.nb_read_frames);assert.equal(proof.r_frame_rate,bg.r_frame_rate);
 exec('ffmpeg',['-nostdin','-v','error','-xerror','-i',candidate,'-f','null','-']);
 if(existsSync(target))throw Error('不会覆盖已有文件：'+target);
 renameSync(candidate,target);console.log(JSON.stringify({output:target,frames:Number(proof.nb_read_frames),fps:proof.r_frame_rate}));
}finally{rmSync(tmp,{recursive:true,force:true});}
