const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path'),os=require('node:os'),{once}=require('node:events')
// Adapted from the user-provided Finn V6 render-qhd.cjs; original archives preserved.
process.chdir(__dirname)
const [mode='render',film='custom',...args]=process.argv.slice(2)
const fail=(x)=>{throw Error(x)}
const opt=(k,d)=>{let i=args.indexOf('--'+k);return i<0?d:args[i+1]??fail('Missing --'+k+' value')}
const candidates=[process.env.CHROME,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Chromium.app/Contents/MacOS/Chromium','/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser',...['ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'].flatMap(k=>['/Google/Chrome/Application/chrome.exe','/Microsoft/Edge/Application/msedge.exe'].map(s=>process.env[k]+s))]
const exe=candidates.find(x=>{if(!x||!fs.existsSync(x))return false;const r=cp.spawnSync(x,['--version'],{encoding:'utf8',timeout:5000});return !r.error&&r.status===0})
function ff(cmd,a){
 let r=cp.spawnSync(cmd,a,{encoding:'utf8',maxBuffer:5*1024*1024})
 if(r.error||r.status)fail(r.error?.message||r.stderr)
 return r.stdout
}
async function run(){
 if(film!=='custom')fail('Use render.cjs for other films')
 const required=['coastlines','main','room','world','end','eclipse','films','episode','timeline-qhd'].map(x=>x+'.js').concat('finn.mjs')
 const missing=required.filter(f=>!fs.existsSync(f))
 if(missing.length)fail('Finn 工程不完整，缺少 '+missing.join(', ')+'；请从 Forma integrations/finn/cli.mjs prepare 创建独立工程')
 let puppeteer;try{const expected=require('./package-lock.json').packages['node_modules/puppeteer-core'].version;const installed=require('./node_modules/puppeteer-core/package.json').version;if(expected!==installed)fail('puppeteer-core 版本与锁不一致');puppeteer=require('./node_modules/puppeteer-core')}catch{fail('缺少项目锁定依赖或版本不符；在本工程执行 npm ci --ignore-scripts')}
 if(!exe)fail('没有可运行的 Chrome/Chromium；安装浏览器或将 CHROME 指向实际可执行文件，而非失效启动器')

 if(!['frames','render','proof','check'].includes(mode))fail('Use check, frames, proof or render')
 if(!/^[a-zA-Z0-9_-]+$/.test(film))fail('Invalid film name')
 if(mode!=='frames'){ff('ffmpeg',['-version']);ff('ffprobe',['-version'])}
 let b=await puppeteer.launch({executablePath:exe,headless:true,args:['--disable-gpu','--disable-dev-shm-usage','--no-first-run','--disable-background-networking',...(process.env.FINN_ISOLATED_NO_SANDBOX==='1'?['--no-sandbox']:[])]})
 let temp=fs.mkdtempSync(path.join(os.tmpdir(),'finn-film-')),ffproc,pending
 try{
  const p=await b.newPage(),errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.setContent('<!doctype html><canvas id="movie" width="2560" height="1440"></canvas>')
  // Explicit compatibility bridge for the legacy classic-script engine only.
  // ESM remains the single canonical implementation.
  const moduleURL='data:text/javascript;base64,'+fs.readFileSync('finn.mjs').toString('base64')
  await p.evaluate(async url=>{const m=await import(url);globalThis.FinnLight=m.FinnLight;globalThis.FinnRhythm=m.FinnRhythm},moduleURL)
  for(let f of ['coastlines','main','room','world','end','eclipse','films','episode','timeline-qhd']){
   await p.addScriptTag({content:fs.readFileSync(f+'.js','utf8')+'\n//# sourceURL='+f+'.js'})
   if(errors.length)fail(f+': '+errors.join(', '))
  }
  let info=await p.evaluate(key=>selectFilm(key),film),fps=info.fps
  console.log(info.title,info.frames,'frames at',fps,'fps')
  const prefix=path.join('out',film)
  fs.mkdirSync('out',{recursive:true})
  async function draw(i,width,blur){
   const jpeg=await p.evaluate(([i,width,blur])=>{
    c.setTransform(4/3,0,0,4/3,0,0);expose(i/fps,1)
    if(width===2560)return movie.toDataURL('image/jpeg',.995)
    const a=layer(width,width*9/16),d=a.getContext('2d')
    d.imageSmoothingQuality='high';d.drawImage(movie,0,0,a.width,a.height);return a.toDataURL('image/jpeg',.944)
   },[i,width,blur])
   if(errors.length)fail(errors.join(', '))
   return Buffer.from(jpeg.split(',')[1],'base64')
  }
  if(mode==='check'){await draw(0,640,1);console.log('Ready',info.markers);return}
  if(mode==='frames'){
   let times=args.length?args.map(Number):info.markers.flatMap(([start],i)=>[start, (start+(info.markers[i+1]?.[0]??info.duration))/2])
   for(let t of times){
    if(!Number.isFinite(t)||t<0||t>=info.duration)fail('Frame out of range '+t)
    let i=Math.min(info.frames-1,Math.round(t*fps));fs.writeFileSync(prefix+'-'+String(i).padStart(5,'0')+'.jpg',await draw(i,2560,1))
   }
   console.log('See out/ for stills');return
  }
  const a=Math.round(Number(opt('from',0))*fps),z=Math.round(Number(opt('to',info.duration))*fps)
  if(!(a>=0&&a<z&&z<=info.frames))fail('Use --from and --to in seconds within the film')
  const seconds=(z-a)/fps,proof=mode==='proof',width=proof?960:2560
  const name=opt('name',film+'-'+mode+(a||z!==info.frames?'-'+a+'-'+z:''))
  if(!/^[a-z0-9_-]+$/i.test(name))fail('Use a short file name without extension')
  const out=path.join('out',name+'.mp4');pending=path.join('out','.'+name+'-'+process.pid+'.mp4')
  if(fs.existsSync(out)&&!args.includes('--replace'))fail(out+' already exists. Pick --name or deliberately use --replace')
  let audio=opt('audio',proof?'cues':'production.wav'),inputs=[],mapping=['-map','0:v:0']
  if(!proof){
   if(['none','cues'].includes(audio))fail('Use proof mode for silent or cue sketches. Supply a finished soundtrack.')
   if(audio==='production.wav'){
    const plan=require('./production.json')
    if(!fs.existsSync(audio)||!fs.existsSync('voice.wav'))fail('Prepare voice.wav and run node mix.cjs first')
    if(['voice.wav','production.json','mix.cjs','music.wav'].some(f=>fs.existsSync(f)&&fs.statSync(f).mtimeMs>fs.statSync(audio).mtimeMs))fail('Mix is stale. Run node mix.cjs')
    if(Math.abs(plan.duration-info.duration)>.0167||JSON.stringify(plan.beats)!==JSON.stringify(info.markers.map(m=>m[0])))fail('Match production.json beats and duration to the actual shot times')
   }
  }
  if(audio!=='none'){
   if(audio==='cues'){audio=path.join(temp,'cues.wav');require('./sound.cjs')(info,audio)}
   else if(!fs.existsSync(audio))fail('Missing local soundtrack '+audio)
   let duration=Number(ff('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',audio]))
   if(!proof&&(!Number.isFinite(duration)||Math.abs(duration-info.duration)>.05))fail('Supply a complete soundtrack matching the picture length')
   if(duration<z/fps-.05)console.warn('Soundtrack ends early. Padding with silence.')
   if(duration>info.duration+.1)console.warn('Audio will be trimmed at film end. Listen for a clipped line.')
   inputs.push('-i',audio)
   mapping.push('-map','1:a:0','-af','apad,atrim=start='+a/fps+':duration='+seconds+',asetpts=PTS-STARTPTS','-ar','48000','-c:a','aac','-b:a','224k')
  }
  ffproc=cp.spawn('ffmpeg',['-v','error','-y','-f','mjpeg','-framerate',String(fps),'-i','pipe:0',...inputs,...mapping,'-t',String(seconds),'-vf','scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-threads','4','-preset',proof?'veryfast':'veryfast','-crf',proof?'20':'15','-movflags','+faststart',pending],{stdio:['pipe','inherit','inherit']})
  const closed=once(ffproc,'close')
  ffproc.stdin.on('error',e=>errors.push(e.message))
  for(let i=a;i<z;i++){
    if(ffproc.exitCode!==null||errors.length)fail('Encoder failed '+errors.join(', '))
    const img=await draw(i,width,proof?1:3)
    await new Promise((res,rej)=>ffproc.stdin.write(img,e=>e?rej(e):res()))
    if((i-a)%90===0)console.log(i-a,'/',z-a)
  }
  ffproc.stdin.end()
  if((await closed)[0]!==0)fail('FFmpeg export failed')
  const meta=JSON.parse(ff('ffprobe',['-v','error','-show_streams','-of','json',pending]))
  const v=meta.streams.find(s=>s.codec_type==='video'),au=meta.streams.find(s=>s.codec_type==='audio')
  if(+v.nb_frames!==z-a||v.width!==width||Math.abs(+v.duration-seconds)>.04||(audio!=='none'&&(!au||Math.abs(+au.duration-seconds)>.05)))fail('Unexpected dimensions, frame count or audio length')
  fs.renameSync(pending,out)
  console.log(out,v.width+'x'+v.height,v.nb_frames,'frames',au?'with audio':'silent')
 }finally{
  if(ffproc&&ffproc.exitCode===null)ffproc.kill()
  await b.close();fs.rmSync(temp,{recursive:true,force:true});if(pending&&fs.existsSync(pending))fs.rmSync(pending)
 }
}
run().catch(e=>{console.error(e);process.exitCode=1})
