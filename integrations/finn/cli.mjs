import {createHash} from "node:crypto";
import {readFile,stat,mkdir,writeFile,copyFile,realpath} from "node:fs/promises";
import {existsSync,constants} from "node:fs";
import {spawnSync} from "node:child_process";
import {dirname,resolve,join,relative,sep,isAbsolute,basename} from "node:path";
import {fileURLToPath} from "node:url";
import {ZipReader,Uint8ArrayReader,Uint8ArrayWriter} from "@zip.js/zip.js";
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,"../..");
const source=join(repo,"library/guides/design-assets/kutzergast");
const packs=[
 {name:"kutzergast.zip",sha256:"7b4440bc52bda30ea0a0d6c78e2b198cd1a9257e8feb2226f685e416d80d2840"},
 {name:"finn-light.zip",sha256:"39290f68067f97a345d7f7a019a12fa075a80d6936f74cf031b7bd7ab559d0bf"},
];
const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const scripts=["coastlines","main","room","world","end","eclipse","films","episode","timeline-qhd"].map(x=>x+".js");
const projectFiles=[...scripts,"finn.mjs","render-qhd.cjs","package.json","package-lock.json","sound.cjs","mix.cjs","production.json"];
async function packStatus(p){
 const path=join(source,p.name);
 try{const info=await stat(path);if(info.size>20*1024*1024)return {...p,path,status:"oversize"};
   const bytes=await readFile(path),actual=hash(bytes);return {...p,path,status:actual===p.sha256?"ok":"digest-mismatch",actual,bytes:info.size};}
 catch(e){return {...p,path,status:e.code==="ENOENT"?"missing":"unreadable"};}
}
function version(exe,args=["--version"]){
 if(!exe)return null;
 const r=spawnSync(exe,args,{encoding:"utf8",timeout:7000,windowsHide:true});
 return r.error||r.status!==0?null:(r.stdout.trim()||r.stderr.trim()).split("\n")[0];
}
function browsers(){return [process.env.CHROME,"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome","/Applications/Chromium.app/Contents/MacOS/Chromium",
 "/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser",...["ProgramFiles","ProgramFiles(x86)","LOCALAPPDATA"].flatMap(k=>process.env[k]?["/Google/Chrome/Application/chrome.exe","/Microsoft/Edge/Application/msedge.exe"].map(s=>process.env[k]+s):[])].filter(Boolean);}
async function doctor(project){
 const archives=await Promise.all(packs.map(packStatus)),node=process.versions.node;
 const [major,minor]=node.split(".").map(Number);
 const chrome=browsers().map(path=>({path,version:version(path)})).find(x=>x.version)??null;
 const tools={node,node_ok:major>22||major===22&&minor>=12,chrome,ffmpeg:version("ffmpeg",["-version"]),ffprobe:version("ffprobe",["-version"])};
 const python=process.platform==="win32"?"python":"python3";
 const edge=version(python,["-c","import numpy, cv2; print('numpy '+numpy.__version__+', opencv '+cv2.__version__)"]);
 let target=null;
 if(project){const missing=projectFiles.filter(f=>!existsSync(join(project,f)));
  let puppeteer=null;try{puppeteer=JSON.parse(await readFile(join(project,"node_modules","puppeteer-core","package.json"),"utf8")).version;}catch{}
  // The package's own exact locked version, not an arbitrary installed version.
  let expected=null;try{const lock=JSON.parse(await readFile(join(project,"package-lock.json"),"utf8"));expected=lock.packages?.["node_modules/puppeteer-core"]?.version??null;}catch{}
  target={path:project,missing,puppeteer,expected,ready:missing.length===0&&!!expected&&puppeteer===expected};
 }
 const archive_ready=archives.every(x=>x.status==="ok"),runtime_ready=tools.node_ok&&!!tools.chrome&&!!tools.ffmpeg&&!!tools.ffprobe;
 return {archives,tools,edge1080_optional:{python,version:edge,ready:!!edge&&!!tools.ffmpeg,required_for_qhd:false},project:target,archive_ready,runtime_ready,ready:runtime_ready&&!!target?.ready,
  next:[...archives.filter(x=>x.status!=="ok").map(x=>"缺失/损坏 "+x.name+"：从已核对的 Forma main 获取同名原始文件（不要用其他包替代）"),
   ...(!tools.chrome?["CHROME 指向实际可执行的 Chrome/Chromium（启动器存在不代表可运行）"]:[]),...(!target?["先 prepare 一个新的工程目录"]:target.ready?[]:["核对缺失文件；在目标工程执行 npm ci --ignore-scripts"]) ]};
}
async function extract(name,select,dest){
 const p=packs.find(p=>p.name===name),bytes=await readFile(join(source,name));
 if(hash(bytes)!==p.sha256)throw Error(name+" SHA-256 不符，拒绝解压");
 const zr=new ZipReader(new Uint8ArrayReader(bytes));let total=0;
 try{
  for(const entry of await zr.getEntries()){
   if(entry.directory)continue;
   const file=select(entry.filename);
   if(!file)continue;
   if(file!==basename(file)||file.includes("\\")||file==="."||file===".."||entry.uncompressedSize>16*1024*1024||(total+=entry.uncompressedSize)>32*1024*1024)throw Error("不安全的 ZIP 条目："+entry.filename);
   const data=await entry.getData(new Uint8ArrayWriter());await writeFile(join(dest,file),data,{flag:"wx"});
  }
 }finally{await zr.close();}
}
async function prepare(dest,install){
 const states=await Promise.all(packs.map(packStatus));
 if(states.some(p=>p.status!=="ok"))throw Error("源包缺失或内容不符："+states.filter(p=>p.status!=="ok").map(p=>p.name+" "+p.status).join("、")+"；先运行 doctor");
 const path=resolve(dest);if(existsSync(path))throw Error("请指定不存在的新工程目录；不覆盖旧工程");
 const base=await realpath(repo),parent=await realpath(dirname(path)),realDest=resolve(parent,basename(path));
 const inLibrary=relative(join(base,"library"),realDest);
 if(!inLibrary||(!isAbsolute(inLibrary)&&inLibrary!==".."&&!inLibrary.startsWith(".."+sep)))throw Error("制作工程不能写在资料库目录");
 await mkdir(realDest);
 await extract("kutzergast.zip",name=>/^kutzergast\/assets\/studio\/[^/]+\.(js|cjs|html|json)$/.test(name)?basename(name):null,realDest);
 await extract("finn-light.zip",name=>["timeline-qhd.js","edge.py","light-compare.jpg"].includes(name)?name:null,realDest);
 for(const f of ["finn.mjs","render-qhd.cjs","README.md"])await copyFile(join(here,f),join(realDest,f==="README.md"?"FINN-README.md":f),constants.COPYFILE_EXCL);
 await writeFile(join(realDest,"forma-finn-source.json"),JSON.stringify({schema:"forma-finn-source/v1",archives:packs},null,2),{flag:"wx"});
 if(install){const r=spawnSync(process.platform==="win32"?"npm.cmd":"npm",["ci","--ignore-scripts","--no-audit","--no-fund"],{cwd:realDest,stdio:"inherit",shell:process.platform==="win32"});if(r.error||r.status!==0)throw Error("工程已创建，依赖安装失败；请在工程内重试 npm ci --ignore-scripts");}
 console.log(JSON.stringify(await doctor(realDest),null,2));
}
const [cmd,project,...args]=process.argv.slice(2);
try{
 if(cmd==="doctor"&&!args.length)console.log(JSON.stringify(await doctor(project?resolve(project):null),null,2));
 else if(cmd==="prepare"&&project&&args.every(x=>x==="--install")&&args.length<=1)await prepare(project,args.includes("--install"));
 else throw Error("node integrations/finn/cli.mjs doctor [工程目录] | prepare <新工程目录> [--install]");
}catch(e){console.error(e.message);process.exitCode=1;}
