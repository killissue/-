import { randomUUID } from "node:crypto";
import { readFile,rename,unlink,writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getReverseClip } from "../server/src/reverse-video";
import { styleProfile,type StyleKind,type StyleProfile } from "../shared/reverse-style";

async function validateSource(folder:string,profile:StyleProfile) {
  const clip=await getReverseClip(folder,profile.clipId);
  if(!clip || profile.rules.some(rule=>rule.times.some(([,end])=>end>clip.duration)))
    throw Error("请使用本项目中的参考片，并将风格依据限定在原片时长内。");
}

export async function readStyleProfiles(folder:string) {
  const profiles:Partial<Record<StyleKind,StyleProfile>>={};
  for(const kind of ["visual","script"] as const) {
    const text=await readFile(resolve(folder,kind+"-style.json"),"utf8").catch(error=>{
      if(error.code==="ENOENT")return null;
      throw error;
    });
    if(text===null) continue;
    const record=styleProfile.parse(JSON.parse(text));
    if(record.kind!==kind) throw Error("风格类型和文件不一致。");
    await validateSource(folder,record);
    profiles[kind]=record;
  }
  return profiles;
}

export async function saveStyleProfile(folder:string,input:unknown) {
  const profile=styleProfile.parse(input);
  await validateSource(folder,profile);
  const temp=resolve(folder,".style-"+randomUUID()+".tmp");
  await writeFile(temp,JSON.stringify(profile,null,2),{flag:"wx"});
  try {
    await rename(temp,resolve(folder,profile.kind+"-style.json"));
  } finally { await unlink(temp).catch(()=>{}); }
  return {kind:profile.kind,count:profile.rules.length};
}
