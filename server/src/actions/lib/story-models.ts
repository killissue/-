import {createHash} from "node:crypto";
import {existsSync,lstatSync,readFileSync,realpathSync} from "node:fs";
import {isAbsolute,relative,resolve,sep} from "node:path";
import type {Ctx} from "../../../../runtime/actions";
import {inspectGlbBuffer} from "../../../../shared/glb-inspect.mjs";
import {type StoryStage,type StoryStageModel} from "../../../../shared/story-stage";
import {designResourceRecords} from "../design-library";
import {BusinessError} from "./audit";

const signature=(pin:StoryStageModel)=>[pin.resource_id,pin.ref,pin.sha256,pin.bytes].join(":");
function verifyBytes(library:string,pin:StoryStageModel){
  try{
    const base=realpathSync(resolve(library,"guides"));
    const path=resolve(base,pin.ref.slice("/guides/".length));
    if(!existsSync(path))throw Error("missing");
    const resolved=realpathSync(path),rel=relative(base,resolved);
    const compare=(p:string)=>process.platform==="win32"?p.toLowerCase():p;
    if(compare(resolved)!==compare(path))throw Error("model link");
    if(!rel||rel===".."||rel.startsWith(".."+sep)||isAbsolute(rel)||!lstatSync(resolved).isFile()||lstatSync(resolved).size!==pin.bytes)throw Error("path or size");
    const data=readFileSync(resolved);
    if(createHash("sha256").update(data).digest("hex")!==pin.sha256)throw Error("hash");
    inspectGlbBuffer(data);
  }catch{throw new BusinessError("模型原件缺失、改变或无效："+pin.resource_id);}
}

/** Validate new bindings against current project scope and immutable original bytes.
 * An existing saved pin may keep its historical file even if the catalogue has
 * advanced. Do not rehash unchanged bindings on every keystroke or timeline edit.
 */
export function verifyStoryModelBindings(ctx:Ctx,projectId:number,before:StoryStage,next:StoryStage){
  const old=new Map(before.objects.flatMap(object=>object.model?[[object.id,signature(object.model)] as const]:[]));
  const oldPins=new Set(old.values());
  const changed=next.objects.flatMap(object=>object.model&&old.get(object.id)!==signature(object.model)?[object.model]:[]);
  if(!changed.length)return;
  const resources=designResourceRecords(ctx.paths.library,{projectId},ctx.paths.data);
  const seen=new Set<string>();
  for(const pin of changed){
    const sig=signature(pin);
    if(seen.has(sig))continue;seen.add(sig);
    if(!oldPins.has(sig)){
      const entry=resources.find(row=>row.id===pin.resource_id&&row["kind"]==="model");
      const matches=Array.isArray(entry?.files)?entry.files.some(file=>file?.ref===pin.ref&&file?.model?.sha256===pin.sha256&&file?.model?.bytes===pin.bytes):false;
      // Existing content-addressed older versions of a still-in-scope library
      // entry can be imported without silently rebinding to the current model.
      const historical=!!entry&&pin.ref===`/guides/design-assets/${pin.resource_id}/model-${pin.sha256}.glb`;
      if(!matches&&!historical)throw new BusinessError("模型引用未登记或不在本项目资料范围："+pin.resource_id);
    }
    verifyBytes(ctx.paths.library,pin);
  }
}
