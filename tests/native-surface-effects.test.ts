import {expect,test} from "bun:test";
import * as T from "three";
import {applyStoryStageOperations,createDemoStoryStage,storyStageSchema} from "../shared/story-stage";
import {configureNativeSurface,slopeCorrectedShadowChunk} from "../client/src/story-stage/native-surface-effects";

test("new surface settings are absent in legacy stages, independent, bounded and reversible",()=>{
 const original=createDemoStoryStage();
 const legacy=applyStoryStageOperations(original,[{kind:"set_render_direction",changes:{quality:"balanced"}}]);
 expect(legacy.render_direction?.floor_reflection).toBeUndefined();
 expect(legacy.render_direction?.reflection_ripple).toBeUndefined();
 expect(legacy.render_direction?.world_grain).toBeUndefined();
 expect(legacy.render_direction?.slope_shadows).toBeUndefined();
 const next=applyStoryStageOperations(legacy,[{kind:"set_render_direction",changes:{floor_reflection:.8,world_grain:.6,slope_shadows:true}},{kind:"set_render_direction",changes:{reflection_ripple:.4}}]);
 expect(next.objects).toEqual(legacy.objects);expect(next.camera).toEqual(legacy.camera);
 expect(next.render_direction).toMatchObject({floor_reflection:.8,reflection_ripple:.4,world_grain:.6,slope_shadows:true});
 expect(storyStageSchema.parse(JSON.parse(JSON.stringify(next)))).toEqual(next);
 expect(applyStoryStageOperations(next,[{kind:"clear_render_direction"}])).toEqual(original);
 for(const changes of [{floor_reflection:.9},{reflection_ripple:-1},{world_grain:Infinity},{slope_shadows:"true"}]){
  expect(()=>applyStoryStageOperations(original,[{kind:"set_render_direction",changes} as any])).toThrow();
 }
});

test("local optional shaders restore prior program and do not mutate Three global chunks",()=>{
 const material=new T.MeshStandardMaterial(),baselineHook=material.onBeforeCompile,baselineKey=material.customProgramCacheKey;
 const other=new T.MeshStandardMaterial(),otherHook=other.onBeforeCompile;
 const source=T.ShaderChunk.shadowmap_pars_fragment;
 const modified=slopeCorrectedShadowChunk();
 expect(modified).toContain("cross(dFdx(shadowCoord.xyz),dFdy(shadowCoord.xyz))");
 expect(modified.match(/clamp\(dot\(formaReceiverGradient,/g)).toHaveLength(5);
 expect(T.ShaderChunk.shadowmap_pars_fragment).toBe(source);
 expect(()=>slopeCorrectedShadowChunk("no longer compatible")).toThrow();
 configureNativeSurface(material,0,false);
 expect(material.onBeforeCompile).toBe(baselineHook);
 configureNativeSurface(material,.6,true);const version=material.version,hook=material.onBeforeCompile;
 expect(material.customProgramCacheKey()).toContain("forma-native-surface-v1:gs");
 configureNativeSurface(material,.7,true);expect(material.version).toBe(version);expect(material.onBeforeCompile).toBe(hook);
 expect(other.onBeforeCompile).toBe(otherHook);
 configureNativeSurface(material,0,false);expect(material.onBeforeCompile).toBe(baselineHook);
 expect(material.customProgramCacheKey).toBe(baselineKey);
 material.dispose();other.dispose();
});


import renderDirectionManifest from "../shared/capabilities/forma-render-direction.json";
import {currentCapabilityContracts} from "../server/src/actions/lib/capability-match";
import {capabilityContractsSchema} from "../shared/capability-match";
test("legacy stock capability gains new append-only route without touching the saved row or custom records",()=>{
 const contracts=capabilityContractsSchema.parse(renderDirectionManifest.contracts);
 const stock=contracts.slice(0,4);
 const row={slug:renderDirectionManifest.slug,repoUrl:renderDirectionManifest.repo_url,version:renderDirectionManifest.version,contractsJson:JSON.stringify(stock)} as Parameters<typeof currentCapabilityContracts>[0];
 const before=row.contractsJson;
 expect(currentCapabilityContracts(row)).toEqual(contracts);
 expect(row.contractsJson).toBe(before);
 expect(currentCapabilityContracts({...row,version:"custom-version"})).toEqual(stock);
 expect(currentCapabilityContracts({...row,contractsJson:"[]"})).toEqual([]);
 const custom=[{...stock[0]!,gives:"用户自定义"}];
 expect(currentCapabilityContracts({...row,contractsJson:JSON.stringify(custom)})).toEqual(custom);
});
