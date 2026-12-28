import {isProjectCache} from "../shared/design-resources.mjs";
import {readFileSync,writeFileSync,existsSync,mkdirSync,renameSync} from "node:fs";
import {execFileSync} from "node:child_process";

const catalog="library/guides/design-assets/catalog.json";
const packCatalog="library/packs/catalog.json";
const local=e=>isProjectCache(e)||e.id==="nopia-anime-fx"||e.id.startsWith("local-boris.");
const packedBinary=/\.(png|jpe?g|webp|gif|hdr|ktx2|wav|mp3|ogg|m4a|flac|opus)$/i;
function packedBinaryFiles(){
  if(!existsSync(packCatalog))return new Set();
  const files=new Set();
  for(const pack of JSON.parse(readFileSync(packCatalog,"utf8")).packs??[]){
    for(const file of pack.files??[]){
      if(packedBinary.test(file.path))files.add("library/guides/design-assets/"+pack.pack_id+"/"+file.path);
    }
  }
  return files;
}
const git=(...args)=>execFileSync("git",args,{encoding:"utf8",maxBuffer:32*1024*1024});
const mode=process.argv[2];
const backup="data/local-design-resources.json";
if(mode==="install"){
  git("config","--local","filter.forma-public.clean","node scripts/public-resources.mjs clean");
  git("config","--local","filter.forma-public.smudge","node scripts/public-resources.mjs restore");
  git("config","--local","filter.forma-public.required","true");
}else if(mode==="stage"){
  const {resources}=JSON.parse(readFileSync(catalog,"utf8"));
  const privateDirs=resources.filter(local).map(e=>"library/guides/design-assets/"+e.id+"/");
  const files=git("ls-files","-z","--","library/guides/design-assets").split("\0").filter(f=>privateDirs.some(d=>f.startsWith(d)));
  for(let i=0;i<files.length;i+=40)git("rm","--cached","--ignore-unmatch","--",...files.slice(i,i+40));
  git("add","--renormalize","--",catalog);
  const staged=JSON.parse(git("show",":"+catalog));
  if(staged.resources.some(local))throw Error("Local resources present in Git index");
  const tracked=new Set(git("ls-files","-z","--","library/guides/design-assets").split("\0"));
  const packed=packedBinaryFiles();
  for(const e of staged.resources){
    for(const ref of [e.poster,e.archive,e.guide,...(e.files??[]).map(f=>f.ref)]){
      if(!ref?.startsWith("/guides/design-assets/"))continue;
      const file="library"+decodeURIComponent(ref);
      if(packed.has(file))continue;
      if(/^[a-z0-9][a-z0-9._-]{0,79}$/.test(e.id)&&!file.includes("\\")&&!tracked.has(file)&&existsSync(file)&&file.startsWith("library/guides/design-assets/"+e.id+"/")&&!file.includes("/../")){
        git("--literal-pathspecs","add","-f","--",file);
      }
    }
  }
}else if(mode==="clean"||mode==="restore"){
  const data=JSON.parse(readFileSync(0,"utf8"));
  if(mode==="clean"){
    const rows=data.resources.filter(local);
    data.resources=data.resources.filter(e=>!local(e));
    // Keep a recovery copy only when filtering the live local catalog.
    if(existsSync(catalog)&&JSON.stringify(JSON.parse(readFileSync(catalog,"utf8")).resources.filter(local))===JSON.stringify(rows)){
      mkdirSync("data",{recursive:true});
      writeFileSync(backup+"."+process.pid,JSON.stringify(rows));
      renameSync(backup+"."+process.pid,backup);
    }
  }else if(existsSync(backup)){
    const ids=new Set(data.resources.map(e=>e.id));
    data.resources.push(...JSON.parse(readFileSync(backup,"utf8")).filter(e=>!ids.has(e.id)));
  }
  process.stdout.write(JSON.stringify(data)+"\n");
}else throw Error("Expected install, stage, clean or restore");
