// The repo's exact native film module (imported by authored scene), not mock renderer.
// Vite browser bundle and deterministic frame streaming, matching render-motion's technique.
import {build} from 'vite';
import {chromium} from 'playwright';
import {createHash} from 'node:crypto';
import {spawn,execFileSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {renderBrowser} from '../../../scripts/lib/media-tools.mjs';
import {mediaTool,verifyVideoOutput,playbackChecks} from '../../../scripts/lib/video-output.mjs';
const dir=dirname(fileURLToPath(import.meta.url)),root=resolve(dir,'../../..');
const out=join(dir,'output');await mkdir(out,{recursive:true});
const result=await build({configFile:false,root,publicDir:false,logLevel:'error',build:{write:false,lib:{entry:join(dir,'night.scene.ts'),formats:['iife'],name:'makeMotion',fileName:'motion'},rollupOptions:{output:{inlineDynamicImports:true}}}});
const code=(Array.isArray(result)?result[0]:result).output.find(c=>c.isEntry).code;
await writeFile(join(out,'editable-bundle.js'),code);
const browser=await chromium.launch({headless:true,executablePath:renderBrowser(),args:['--disable-dev-shm-usage','--font-render-hinting=none']});
try {
 const page=await browser.newPage({viewport:{width:1280,height:720}});
 page.on('pageerror',e=>console.error(e));
 await page.route('**/*',r=>r.abort());await page.addScriptTag({content:code});
 const info=await page.evaluate(()=>{const film=window.makeMotion();window.paint=(f)=>film.paint(f).toDataURL('image/png').split(',')[1];return film.info});
 if(info.frames!==360||info.fps!==24||info.width!==1280||info.height!==720)throw Error(JSON.stringify(info));
 const paint=async f=>Buffer.from(await page.evaluate(f=>window.paint(f),f),'base64');
 const representative=[18,68,96,150,188,237,270,342];
 const digests={};
 for(const f of representative){const p=await paint(f);await writeFile(join(out,'frame-'+String(f).padStart(3,'0')+'.png'),p);digests[f]=createHash('sha256').update(p).digest('hex')}
 const same=createHash('sha256').update(await paint(96)).digest('hex')===digests[96];
 if(!same)throw Error('Random seek inconsistency');
 if(process.argv.includes('--stills')){console.log(JSON.stringify({info,digests,same}));process.exitCode=0;}
 else{
 const file=join(out,'motion-graphics.mp4');
 const start=Date.now();
 const ff=spawn(mediaTool('ffmpeg'),['-v','error','-y','-f','image2pipe','-framerate','24','-c:v','png','-i','pipe:0','-an','-vf','scale=out_color_matrix=bt709:out_range=tv,format=yuv420p','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-c:v','libx264','-preset','fast','-crf','14','-threads','2','-movflags','+faststart',file],{stdio:['pipe','ignore','inherit']});
 const completion=once(ff,'close');
 for(let f=0;f<360;f++){if(!ff.stdin.write(await paint(f)))await once(ff.stdin,'drain');if(f%60===0)console.log('Rendered '+f+'/360');}
 ff.stdin.end();const [status]=await completion;if(status!==0)throw Error('FFmpeg exit '+status);
 const media=await verifyVideoOutput(file,info);
 const checks=await playbackChecks(file,media);
 execFileSync(mediaTool('ffmpeg'),['-v','error','-xerror','-i',file,'-f','null','-']);
 const probe=JSON.parse(execFileSync(mediaTool('ffprobe'),['-v','error','-count_frames','-show_entries','stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,duration:format=duration','-of','json',file],{encoding:'utf8'}));
 const proof={schema:'forma-three-route-benchmark/v1',route:'motion-graphics',repoCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),source:'night.scene.ts',engine:'client/src/motion/render.ts film() and shared/press-motion.ts progress()',contract:'forma-choreography / exposure — actual film() paint clock; direct authored scene rather than registry-backed invocation; exposure produces motion-film; full MP4 proof comes from the official CLI and the added render-authored-motion-film contract',command:'LD_LIBRARY_PATH=/tmp/forma-benchmark-browser DIRECTOR_DEBUG_BROWSER=/tmp/forma-benchmark-browser/chromium node work/three-route-benchmark/motion/render.mjs',info,media,checks,ffprobe:probe,decoded:true,randomSeekExact:same,representativeFrameHashes:digests,sha256:createHash('sha256').update(await readFile(file)).digest('hex'),elapsedMs:Date.now()-start,limitations:'Custom local trusted authored scene, direct real film module (render-motion CLI requires tracked client/src/motion scene, so not used unchanged); no database/automatic registration, no audio, no mobile playback test, no physical or skeletal simulation. This direct export is a sampling harness, not the official CLI. V1.1 registers the separate official whole-film contract; use native CLI MP4 receipt for final evidence.'};
 await writeFile(join(out,'evidence.json'),JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
 }
}finally{await browser.close()}
