import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {ZipReader,ZipWriter,Uint8ArrayReader,Uint8ArrayWriter} from "@zip.js/zip.js";

const root=new URL("../library/guides/design-assets/",import.meta.url);
const read=path=>readFileSync(new URL(path,root));
const expected=JSON.parse(read("catalog.json")).resources.find(e=>e.id==="public-sign-figure");
const zip=read("public-sign-figure/spatial-source.zip");
if(createHash("sha256").update(zip).digest("hex")!==expected.archiveSha256)throw Error("Archive hash mismatch");
const solver=readFileSync(new URL("../shared/skeletal-motion/limb-ik.mjs",import.meta.url));
const copy=new URL("public-sign-figure/motion/spatial/limb-ik.mjs",root);
const poseCopy=new URL("public-sign-figure/motion/spatial/pose.mjs",root);
const canonicalCarry=readFileSync(new URL("../shared/skeletal-motion/public-sign-carry.mjs",import.meta.url));
const replacements=new Map([
  ["spatial/limb-ik.mjs",solver],
  ["spatial/pose.mjs",canonicalCarry]
]);
const reader=new ZipReader(new Uint8ArrayReader(zip),{useWebWorkers:false,checkCrc32:true});
const contents=new Map();
const facade=(symbol,file)=>'// Forma live resource entry; the standalone ZIP contains the canonical implementation.\nexport {'+symbol+'} from "../../../../../../shared/skeletal-motion/'+file+'";\n';
if(readFileSync(copy,"utf8")!==facade("solveChain","limb-ik.mjs") ||
   readFileSync(poseCopy,"utf8")!==facade("createPublicSignMotion","public-sign-carry.mjs"))
  throw Error("在线资源入口必须引用唯一骨骼源文件，不能另维护副本");
let changed=false;
try{
  for(const entry of await reader.getEntries()){
    if(contents.has(entry.filename))throw Error("Duplicate archive entry");
    const data=entry.directory?null:await entry.getData(new Uint8ArrayWriter());
    contents.set(entry.filename,data);
  }
}finally{await reader.close()}
for(const [name,bytes] of replacements){
  if(!bytes.equals(contents.get(name)??new Uint8Array()))changed=true;
  contents.set(name,bytes);
}
if(!changed){console.log("骨骼求解器与独立下载包一致");process.exit(0)}
if(process.argv[2]!=="--apply")throw Error("离线包需要更新，请用 --apply 同步");
const writer=new ZipWriter(new Uint8ArrayWriter(),{useWebWorkers:false});
for(const [name,data] of contents){
  await writer.add(name,data?new Uint8ArrayReader(data):undefined,{directory:data===null});
}
const bytes=Buffer.from(await writer.close());
const entry=Object.fromEntries(["kind","title","summary","author","source","guide","keywords","keep","replace","note"].map(k=>[k,expected[k]]));
const args={catalog:"design-assets",id:expected.id,expected,entry,
  files:[{role:"archive",name:"spatial-source.zip",data_base64:bytes.toString("base64")}]};
const response=await fetch("http://127.0.0.1:18735/actions",{method:"POST",redirect:"error",
  headers:await (await import("./lib/control-auth.mjs")).controlAuthHeaders("http://127.0.0.1:18735",{"Content-Type":"application/json"}),body:JSON.stringify({action:"saveDesignResource",args})});
const result=await response.json();
if(!result.ok)throw Error(result.error);

console.log("已更新公共小人的离线求解器和源码包");
