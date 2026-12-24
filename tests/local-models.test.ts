import {test,expect} from "bun:test";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {modelCandidates,readModel} from "../scripts/local-models.mjs";
import {sampleGlb} from "./helpers/model-glb";
import {searchResources} from "../scripts/ai-search.mjs";

test("optional local GLB lookup respects scope, IDs and file integrity",()=>{
  const prev=process.env.FORMA_BORIS_DIR;
  const root=mkdtempSync(join(tmpdir(),"forma-models-"));
  try {
    process.env.FORMA_BORIS_DIR=root;
    expect(modelCandidates("低模飞机")).toEqual([]);
    const base=join(root,"pack/engines/lowpoly/library");
    mkdirSync(base,{recursive:true});
    const file=join(base,"plane.glb");
    const glb=sampleGlb();writeFileSync(file,glb);
    const plane={id:"vehicle.plane",kind:"vehicle",file:"plane.glb",name:"Airplane",bytes:glb.length,
      hash:"sha256:"+createHash("sha256").update(glb).digest("hex")};
    writeFileSync(join(base,"index.json"),JSON.stringify({entries:[plane,{...plane,id:"anim",kind:"animation"}]}));
    expect(modelCandidates("剪纸飞机")).toEqual([]);
    expect(searchResources([],"低模飞机",3).total).toBe(0);
    const page=searchResources([],"低模飞机",3,modelCandidates);
    expect(page.total).toBe(1);
    const id=page.results[0].id;
    expect(id).toBe("boris.vehicle.plane");
    expect(readModel(id,1).resource.file).toBeUndefined();
    expect(readModel(id).resource.file).toBe(file);
    expect(()=>readModel("boris.unknown")).toThrow();
    writeFileSync(file,sampleGlb(1));
    expect(()=>readModel(id)).toThrow();
  } finally {
    if(prev===undefined) delete process.env.FORMA_BORIS_DIR;
    else process.env.FORMA_BORIS_DIR=prev;
    rmSync(root,{recursive:true,force:true});
  }
});
