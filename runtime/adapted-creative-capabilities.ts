import {createHash} from "node:crypto";
import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {createRequire} from "node:module";
import {creativeAdapterIndex,creativeAdapterSlugs} from "../shared/creative-adapter-index";
import fingerprints from "./creative-adapter-stock.json";
const stockFields=["slug","name","description","version","repo_url","license","attribution","kind","interfaces","inputs","outputs","checks","triggers","status","notes","contracts"] as const;
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==="object")return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical((value as Record<string,unknown>)[k])]));
 return value;
}
function hash(row:Record<string,unknown>){
 if(typeof row.notes!=="string")return "";
 const f=Object.fromEntries(stockFields.map(k=>[k,k==="notes"?(row.notes as string).trimEnd():row[k]??null]));
 return createHash("sha256").update(JSON.stringify(canonical(f))).digest("hex");
}
type RecordRow=Record<string,unknown>&{id:number;slug:string};
/** Exact former stock registration only. Raw contracts are used because
 * listCapabilities may project default contracts without storing them.
 * Do not update duplicate, user-customized, wired or explicit-empty rows.
 * Imported history and frozen run data are never rewritten. */
export async function installAdaptedCreativeCapabilities(root:string,data:string,
 call:(name:string,args:unknown)=>Promise<{data:unknown}>,
 rawContracts:(id:number)=>string|null|undefined,beforeUpgrade:()=>unknown){
 let backedUp=false;
 const {capabilities}=(await call("listCapabilities",{})).data as {capabilities:RecordRow[]};
 for(const slug of creativeAdapterSlugs){
  const marker=resolve(data,"capability-"+slug+"-adapted-v2.json");
  if(existsSync(marker))continue;
  const def=creativeAdapterIndex[slug];
  const sharedPath=resolve(root,"shared/capabilities",slug+".json");
  const path=existsSync(sharedPath)?sharedPath:resolve(root,"scripts/capabilities",slug+".json");
  if(!existsSync(path)||!def.files.every(p=>existsSync(resolve(root,p))))continue;
  try{
   if(slug==="roughjs"){
    const pkg=createRequire(resolve(root,"package.json")).resolve("roughjs/package.json");
    if(JSON.parse(readFileSync(pkg,"utf8")).version!=="4.6.6")continue;
   }
   const manifest=JSON.parse(readFileSync(path,"utf8"));
   if(manifest.slug!==slug||manifest.kind!==def.kind||manifest.status!==(slug==="roughjs"?"wired":"registered-manual"))throw Error("创作能力清单身份不符 "+slug);
   const matches=capabilities.filter(c=>c.slug===slug);
   let outcome="preserved";
   if(matches.length===0){
    // Older bundled installers keep a durable receipt even if the user
    // later deletes a row. Never resurrect it via this adapter upgrade.
    if(!existsSync(resolve(data,"capability-"+slug+"-v1.json"))){
     await call("upsertCapability",manifest);outcome="registered";
    }else outcome="user-removed";
   }else if(matches.length===1){
    const row=matches[0]!,raw=rawContracts(row.id);
    // undefined or malformed raw JSON is not verifiable stock.
    if(raw!==undefined&&!row.wired_evidence&&!row.wired_unverified){
     let stored:unknown;let valid=true;
     try{stored=raw===null?undefined:JSON.parse(raw)}catch{valid=false}
     const oldHash=valid?hash({...row,contracts:stored}):"";
     const currentHash=hash(manifest);
     if((fingerprints[slug] as string[]).includes(oldHash)&&oldHash!==currentHash){
      if(!backedUp){beforeUpgrade();backedUp=true;}
      await call("upsertCapability",{...manifest,id:row.id});outcome="upgraded-exact-stock";
     }
    }
   }
   writeFileSync(marker,JSON.stringify({slug,outcome})+"\n");
  }catch(error){console.warn(slug,"创作能力适配尚未登记，下次启动重试：",error)}
 }
}
