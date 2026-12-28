import {readFileSync,realpathSync,statSync} from "node:fs";
import {resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {inspectGlbBuffer} from "../shared/glb-inspect.mjs";
import {createHash} from "node:crypto";

const root=fileURLToPath(new URL("../",import.meta.url));
const aliases={飞机:"airplane",直升机:"helicopter",汽车:"car",卡车:"truck",火车:"train",帆船:"sail",橡树:"oak",冰球:"hockey",胡萝卜:"carrot",沙发:"sofa",书架:"shelf",桌子:"table",大楼:"building",路口:"intersection",斑马:"zebra",公交车:"bus",小鸟:"bird",柴犬:"shiba",救护车:"ambulance",棕榈树:"palm",树木:"tree",房屋:"house",猫咪:"cat",小狗:"dog",恐龙:"dinosaur",火箭:"rocket",鲨鱼:"shark",鲸鱼:"whale",自行车:"bicycle",灯塔:"lighthouse",城堡:"castle"};
function library(){
  const dir=process.env.FORMA_BORIS_DIR || readFileSync(resolve(root,"integrations/boris.local.txt"),"utf8").trim();
  if(!dir) throw Error("未配置 Boris");
  const base=realpathSync(resolve(root,dir,"pack/engines/lowpoly/library"));
  const entries=JSON.parse(readFileSync(base+sep+"index.json","utf8")).entries;
  return {base,entries:entries.filter(x=>x && x.kind!=="animation" && /^[a-z0-9][a-z0-9_.-]+$/i.test(x.id) && typeof x.name==="string" && typeof x.file==="string" && x.file.endsWith(".glb"))};
}
function fileFor(base,x){
  const file=realpathSync(resolve(base,x.file));
  if(!file.startsWith(base+sep)||statSync(file).size!==x.bytes) throw Error("模型路径或大小异常");
  return file;
}
function card(x){
  return {id:"boris."+x.id.toLowerCase(),title:x.name,source:"Boris 3D",summary:["GLB",x.kind,x.licence].join(" · "),author:x.author};
}
export function modelCandidates(query){
  if(!/低模|低多边形|三维|3d|glb|low[ -]?poly|boris/i.test(query)||/不要\s*3d|不要三维|纯二维|纯2d|不使用模型/i.test(query)) return [];
  try{
    const {base,entries}=library();
    const words=new Set(query.toLowerCase().match(/[a-z]{2,}/g));
    for(const [cn,en] of Object.entries(aliases)) if(query.includes(cn)) words.add(en);
    for(const word of ["boris","glb","low","poly","lowpoly","model","style","the","and","with"]) words.delete(word);
    return entries.flatMap(x=>{
      const tokens=new Set([x.name,...(x.tags??[])].join(" ").toLowerCase().match(/[a-z]+/g));
      const hits=[...words].filter(w=>tokens.has(w));
      if(!hits.length && !query.toLowerCase().includes("boris."+x.id.toLowerCase())) return [];
      try{fileFor(base,x)}catch{return []}
      const keywords=Object.keys(aliases).filter(k=>hits.includes(aliases[k]));
      return [{...card(x),keywords:[...keywords,...hits]}];
    });
  }catch{return []}
}
export function readModel(id,level=4){
  const {base,entries}=library();
  const matches=entries.filter(x=>card(x).id===id);
  if(matches.length!==1) throw Error("模型不存在或 ID 不唯一 "+id);
  const x=matches[0],file=fileFor(base,x);
  let validated;
  if(level>=3){
    const data=readFileSync(file);
    inspectGlbBuffer(data);
    if("sha256:"+createHash("sha256").update(data).digest("hex")!==x.hash) throw Error("GLB 校验失败 "+id);
    validated={file,hash:x.hash,native_id:x.id};
  }
  const resource={...card(x),licence:x.licence,credit:x.credit_text,source_url:x.source_url,
    ...(level>=2&&{size_m:x.size_m,forward:x.forward,poly_count:x.poly_count}),...validated};
  return {level,resource};
}
export function borisModels(){
  return library().entries.map(x=>{
    const terms=[x.name,...(x.tags??[])].join(" ").toLowerCase().match(/[a-z]+/g)??[];
    const names=Object.entries(aliases).filter(([,word])=>terms.includes(word)).map(([name])=>name);
    return {id:card(x).id,keywords:["Boris 3D","低模",x.kind,...names,...(x.tags??[])].filter(t=>t&&t.length<=60).slice(0,40)};
  });
}
