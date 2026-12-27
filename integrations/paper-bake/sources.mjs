// Existing fixed cards remain the default. Author-trusted local SVG cards may
// use the same baking/cache implementation without copying the renderer.
import { readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
const stockSpecs=[{id:"bookmark",width:210,height:420,feetY:null,anchors:{grip:[106,72],bottom:[106,350],top:[105,70]}},
{id:"return-tag",width:340,height:180,feetY:null,anchors:{base:[170,164],center:[170,90]}},
{id:"stand-card",width:320,height:350,feetY:318,anchors:{feet:[160,318],center:[160,175]}}];

export function validatePaperSpecs(value){
 if(!Array.isArray(value)||!value.length||value.length>64)throw Error("纸卡规格须为 1–64 张");
 let pixels=0;const ids=new Set(),finite=(x,min,max)=>typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max;
 for(const spec of value){
  if(!spec||typeof spec!=="object"||Array.isArray(spec)||Object.keys(spec).some(k=>!["id","width","height","feetY","anchors"].includes(k)))throw Error("纸卡规格字段不合法");
  const {id,width,height,feetY,anchors}=spec;
  if(typeof id!=="string"||!/^[a-z][a-z0-9_-]{0,63}$/.test(id)||ids.has(id))throw Error("纸卡 ID 不合法或重复："+id);
  ids.add(id);
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||width>2048||height>2048)throw Error("纸卡尺寸越界："+id);
  if(feetY!==null&&!finite(feetY,0,height))throw Error("纸卡接触暗带锚点越界："+id);
  if(!anchors||typeof anchors!=="object"||Array.isArray(anchors)||Object.keys(anchors).length>32)throw Error("纸卡锚点不合法："+id);
  for(const [key,point] of Object.entries(anchors)){
   if(!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(key)||!Array.isArray(point)||point.length!==2||!finite(point[0],0,width)||!finite(point[1],0,height))throw Error("纸卡锚点越界："+id+"/"+key);
  }
  pixels+=width*height;
 }
 if(pixels>16*1024*1024)throw Error("纸卡像素总量超过 16 MiPix");
 // Keep original JSON key order: prior baked cache keys remain unchanged.
 return value;
}

export async function resolvePaperBakeSources(args,here){
 const out=resolve(args[0]??"work/paper-bake-cards");
 if(args[0]?.startsWith("--"))throw Error("用法：bake.mjs 输出目录 [--specs 规格.json [--cards SVG目录]]");
 let specsPath,cardsPath;
 for(let i=1;i<args.length;i+=2){
  const flag=args[i],path=args[i+1];
  if(!path||path.startsWith("--"))throw Error("纸卡参数缺少文件或目录");
  if(flag==="--specs"&&!specsPath)specsPath=resolve(path);
  else if(flag==="--cards"&&!cardsPath)cardsPath=resolve(path);
  else throw Error("未知或重复纸卡参数："+flag);
 }
 if(cardsPath&&!specsPath)throw Error("自定义卡片目录须同时提供 --specs");
 if(!specsPath)return {out,specs:stockSpecs,cardDirectory:join(here,"cards")};
 const info=await stat(specsPath);
 if(!info.isFile()||info.size>256*1024)throw Error("纸卡规格文件无效或超出限制");
 const specs=validatePaperSpecs(JSON.parse(await readFile(specsPath,"utf8")));
 return {out,specs,cardDirectory:cardsPath??join(dirname(specsPath),"cards")};
}
