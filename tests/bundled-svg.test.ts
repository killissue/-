import {expect,test} from "bun:test";
import {resolve} from "node:path";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
const root=resolve(import.meta.dir,"..");
test("built-in SVG contract is available on first launch; explicit deletion stays deleted",async()=>{
 const dir=testDir("bundled-svg");let app=await createApplication(root,dir);
 const close=()=>{app.reader.raw.close();app.raw.close()};
 try{
  const call=async(n:string,args:unknown)=>(await app.call(n,args)).data as any;
  const query={needs:[{key:"words",subject:"字幕",effect:"caption-overlay",dimension:"2d",mode:"authored",outcome:"字幕可读",inputs:["caption-text"],output:"svg"}]};
  const first=(await call("matchCapabilityNeeds",query)).results[0];
  expect(first.candidates.some((c:any)=>c.slug==="forma-svg"&&c.missing_inputs.length===0)).toBe(true);
  const audio=(await call("matchCapabilityNeeds",{needs:[{key:"sound",subject:"配乐",effect:"audio-synthesis",dimension:"audio",mode:"authored",outcome:"生成声音",inputs:["audio-cues"],output:"wav"}]})).results[0];
  expect(audio.candidates.some((c:any)=>c.slug==="procedural-audio-synthesis"&&c.readiness==="check-install")).toBe(true);
  const {capabilities}=await call("listCapabilities",{query:"forma-svg"});
  await call("deleteCapability",{id:capabilities[0].id});close();
  app=await createApplication(root,dir);
  expect((await call("listCapabilities",{query:"forma-svg"})).capabilities).toHaveLength(0);
 }finally{close()}
});
