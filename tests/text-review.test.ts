import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { TextNote } from "../shared/text-review";

test("text ranges follow immutable project versions, preserve ambiguous citations and survive backup", async () => {
  const root = resolve(import.meta.dir, "..");
  const app = await createApplication(root, mkdtempSync(resolve(root,"work/text-review-")), false);
  const call = async <T>(action: string, args: Record<string,unknown>) => (await app.call(action,args)).data as T;
  try {
    const sentence = "从海边出发，寻找灯塔，再返回港口。";
    const quote = "寻找灯塔";
    const {id: project_id} = await call<{id:number}>("createProject",{name:"文字批注测试", goal:"校验定稿", script:`开篇\r\n${sentence}`});
    const head = async () => (await call<{versions:{id:number;script:string;version_no:number}[]}>("getProject",{id:project_id})).versions[0]!;
    const annotations = async () => (await call<{notes:TextNote[]}>("getProjectTextReview",{project_id})).notes;
    const version = await head();
    const firstText = version.script.replaceAll("\r\n", "\n");
    const range = (version_id:number, script:string, quote:string) => ({version_id,start:script.indexOf(quote),end:script.indexOf(quote)+quote.length});
    const {id:note_id} = await call<{id:number}>("createTextReviewNote",{project_id,range:range(version.id,firstText,quote),text:"增强寻找的动机"});
    expect((await annotations())[0]?.location.status).toBe("anchored");
    const save = (script:string, expected_version_id:number) =>
      call("saveVersion",{project_id,script,expected_version_id,change_reason:"完善动作"});
    const shifted = `新标题\n${firstText}\n另处提及寻找灯塔`;
    await save(shifted,version.id);
    expect((await annotations())[0]?.location).toEqual({status:"relocated",start:shifted.indexOf(quote),end:shifted.indexOf(quote)+quote.length});
    await expect(save("过期窗口的文案",version.id)).rejects.toThrow("文案已有新版");
    await expect(call("createTextReviewNote",{project_id,range:range(version.id,firstText,quote),text:"旧版选区"})).rejects.toThrow("正文已有新版");

    const duplicate = `${"字".repeat(40)}${sentence}${"字".repeat(40)}`;
    await save(`${duplicate}\n${duplicate}`,(await head()).id);
    expect((await annotations())[0]?.location.status).toBe("orphaned");
    await save("穿过雾中的桥。", (await head()).id);
    const next = await head();
    const update = (expected_revision:number, operation:Record<string,unknown>) =>
      call("updateTextReviewNote",{project_id,note_id,expected_revision,operation});
    await update(1,{kind:"reattach",range:range(next.id,next.script,"雾中的桥")});
    await expect(update(1,{kind:"set_resolved",resolved:true})).rejects.toThrow("批注已有新版");
    await update(2,{kind:"reply",body:"将下一场的标记设在桥面",author:"Codex"});
    await update(3,{kind:"set_resolved",resolved:true});
    const notes = await annotations();
    expect(notes[0]?.original.quote).toBe(quote);
    expect(notes[0]?.anchor.quote).toBe("雾中的桥");
    expect(notes[0]?.resolved).toBe(true);
    const exported = await call<{json:string}>("exportAll",{include_logs:false});
    await call("importAll",exported);
    expect(await annotations()).toEqual(notes);
    await call("restoreVersion",{project_id,version_id:version.id,expected_version_id:next.id});
    expect((await head()).script).toBe(version.script);
    expect((await head()).version_no).toBe(5);
    expect((await annotations())[0]?.location.status).toBe("orphaned");
    await call("deleteProject",{id:project_id});
    expect(await annotations()).toEqual([]);
  } finally { app.raw.close(); }
});
