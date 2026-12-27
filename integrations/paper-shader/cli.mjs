// Optional offline WebGL2 adapter for Forma's existing paper-shader demo.
import {fileURLToPath,pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {existsSync,readFileSync,mkdirSync,writeFileSync,realpathSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname,relative,isAbsolute,sep} from 'node:path';
const demo=fileURLToPath(new URL('demo.html',import.meta.url));
const root=fileURLToPath(new URL('../../',import.meta.url));
const digest=b=>createHash('sha256').update(b).digest('hex');
const env=process.env.FORMA_PAPER_CHROMIUM;
const executablePath=env || undefined;
async function browserSession(fn) {
  if(env&&(!isAbsolute(env)||!existsSync(env)))throw Error('FORMA_PAPER_CHROMIUM must be an existing absolute Chromium executable');
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({executablePath,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:960,height:620},deviceScaleFactor:1});
    await page.route('**/*',route=>route.request().url().startsWith('file:')?route.continue():route.abort());
    await page.goto(pathToFileURL(demo).href+'?capture');
    await page.waitForFunction(()=>typeof window.captureFrame==='function',undefined,{timeout:10000});
    return await fn(page);
  }finally{await browser.close()}
}
async function sample(page,p) {
  const url=await page.evaluate(({seconds,leftAmplitude,rightAmplitude,mode})=>window.captureFrame(seconds,leftAmplitude,rightAmplitude,mode),p);
  if(!url.startsWith('data:image/png;base64,'))throw Error('Missing PNG');
  const b=Buffer.from(url.split(',')[1],'base64');
  if(b.readUInt32BE(16)!==960||b.readUInt32BE(20)!==354)throw Error('Unexpected dimensions');
  return b;
}
function parsePlan(file){
  if(statSync(file).size>16384)throw Error('Plan too large');
  const p=JSON.parse(readFileSync(file,'utf8'));
  if(!p||typeof p!=='object'||Object.keys(p).sort().join(',')!=='leftAmplitude,mode,rightAmplitude,schema,seconds'||p.schema!=='forma-paper-shader/v1'||!['tear','peel','wipe'].includes(p.mode)||!Number.isFinite(p.seconds)||p.seconds<0||p.seconds>5||![p.leftAmplitude,p.rightAmplitude].every(x=>Number.isFinite(x)&&x>=.01&&x<=.26))throw Error('Invalid paper shader parameters');
  return p;
}
const args=process.argv.slice(2);
try{
  if(args.length===1&&args[0]==='probe'){
    const result=await browserSession(async page=>{
      const p={seconds:2,leftAmplitude:.035,rightAmplitude:.188,mode:'tear'};
      const a=await sample(page,p);await sample(page,{...p,seconds:0});const b=await sample(page,p);
      if(!a.equals(b))throw Error('Nondeterministic frame');
      return {schema:'forma-paper-shader-probe/v1',ready:true,ok:true,renderer:'webgl2',sha256:digest(a),width:960,height:354};
    });console.log(JSON.stringify(result));
  }else if(args.length===5&&args[0]==='render'&&args[1]==='--input'&&args[3]==='--output'){
    const p=parsePlan(args[2]),out=resolve(args[4]),parent=realpathSync(dirname(out));
    const rel=relative(root,parent),inside=rel!=='..'&&!rel.startsWith('..'+sep)&&!isAbsolute(rel);
    if(existsSync(out)||inside&&!['work','deliverables'].includes(rel.split(sep)[0]))throw Error('Use a new output directory outside source or in work/deliverables');
    const png=await browserSession(page=>sample(page,p));
    mkdirSync(out);
    writeFileSync(resolve(out,'frame.png'),png,{flag:'wx'});
    const rec={schema:'forma-paper-shader-receipt/v1',ok:true,renderer:'webgl2',mode:p.mode,parameters:p,files:{'frame.png':digest(png)},sourceSHA256:digest(readFileSync(demo)),width:960,height:354};
    writeFileSync(resolve(out,'receipt.json'),JSON.stringify(rec,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(rec))
  } else throw Error('Usage: probe | render --input plan.json --output new-directory');
}catch(e){console.log(JSON.stringify({ready:false,ok:false,error:String(e.message??e)}));process.exitCode=1}
