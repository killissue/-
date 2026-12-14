import { styleKind } from "../shared/reverse-style";
import { mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { z } from "zod";
import { buildReverseSkill, reverseSkillDigest, validSkillName, type ReversePacket } from "../shared/reverse-package";

export const installRequest=z.strictObject({
  slug:z.string().refine(validSkillName,"Skill 名称无效"),
  kind:styleKind,
  digest:z.string().regex(/^[0-9a-f]{64}$/),
});

// Only the locally generated package is installable. No paths or file contents come from the browser.
export async function installReverseSkill(packet:ReversePacket,input:z.infer<typeof installRequest>) {
  const kit=buildReverseSkill(packet,input.slug,input.kind);
  if(await reverseSkillDigest(kit)!==input.digest) throw Error("项目资料或导出版本已变化，请重新打开导出窗口。");
  const root=resolve(process.env["CODEX_HOME"] || resolve(homedir(),".codex"),"skills");
  const target=resolve(root,kit.slug);
  await mkdir(root,{recursive:true});
  try {
    await mkdir(target);
  } catch(error) {
    if((error as NodeJS.ErrnoException).code==="EEXIST")
      throw Error("同名 Skill 已存在，未覆盖。请在「导出选项」中换一个名称。");
    throw error;
  }
  const refs=resolve(target,"references");
  const created:string[]=[];
  try {
    await mkdir(refs);
    // Publish the entry point only when all references are ready.
    for(const path of ["references/evidence.json","references/methods.md","references/skill-map.html","SKILL.md"] as const) {
      const file=resolve(target,path);
      await writeFile(file,kit.files[path],{encoding:"utf8",flag:"wx"});
      created.push(file);
    }
  } catch(error) {
    for(const file of created) await unlink(file).catch(()=>{});
    await rmdir(refs).catch(()=>{});
    await rmdir(target).catch(()=>{});
    throw error;
  }
  return {slug:kit.slug,path:target};
}
