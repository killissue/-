import {expect,test} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {createApplication} from "../runtime/application";
import {testDir} from "../scripts/lib/test-work.mjs";
import {matchResourceStages} from "../server/src/actions/lib/resource-stage-guidance";
import {sketchDocumentSchema} from "../shared/design-sketch";
const root=resolve(import.meta.dir,".."),lib=resolve(root,"library");
test("wind title is one long-term playable resource, linked to its reusable style and targeted stages",async()=>{
 const folder=resolve(lib,"guides/design-assets/wind-title");
 const catalog=JSON.parse(readFileSync(resolve(lib,"guides/design-assets/catalog.json"),"utf8"));
 const resources=catalog.resources.filter((x:any)=>x.id==="wind-title");
 expect(resources).toHaveLength(1);
 expect(resources[0]).toMatchObject({storage:"long_term",poster:"/guides/design-assets/wind-title/preview.gif"});
 expect(readFileSync(resolve(folder,"preview.gif")).subarray(0,6).toString()).toMatch(/^GIF8[79]a$/);
 const metrics=JSON.parse(readFileSync(resolve(folder,"measurement.json"),"utf8"));
 expect(createHash("sha256").update(readFileSync(resolve(folder,"preview.mp4"))).digest("hex")).toBe(metrics.preview_sha256);
 const doc=sketchDocumentSchema.parse(JSON.parse(readFileSync(resolve(folder,"canvas.json"),"utf8")).sketch);
 expect(doc.keyframes[0]!.shapes).toHaveLength(5);
 expect(doc.motion_scripts?.[0]).toMatchObject({effect:"wind",wind_options:{wind:.85,overlap:.65,shadowDepth:.85,fade:.8}});
 for(const stage of ["visual","production","review"] as const){
  expect(matchResourceStages(lib,"风吹立体字片头",stage,undefined,"风吹立体字").map(x=>x.resource_id)).toContain("wind-title");
  expect(matchResourceStages(lib,"植物光合作用",stage,undefined,"叶片观察").map(x=>x.resource_id)).not.toContain("wind-title");
 }
 const app=await createApplication(root,testDir("wind-title-library"),false);
 const call=async(name:string,args:object={})=>(await app.call(name,args)).data as any;
 try{
  const {id:project_id}=await call("createProject",{goal:"风吹立体字片头",keyword_hints:false});
  const selected=await call("updateProjectDiffusion",{project_id,expected_revision:0,fields:{style:{status:"filled",value:"风吹立体字",ref:"styles/wind-title"}}});
  expect(selected.style_options.candidates[0]).toMatchObject({ref:"styles/wind-title"});
  const rec=await call("recommendForProject",{project_id});
  expect(rec.styles[0]).toMatchObject({id:"styles/wind-title"});
  expect(rec.units.find((x:any)=>x.id==="templates/assets.wind-title")?.matched_by[0]).toContain("styles/wind-title");
 }finally{app.reader.raw.close();app.raw.close();}
});
