import {test,expect} from "bun:test";
import * as T from "three";
import {createStoryStageArt} from "../shared/story-stage-art";
import {applyStoryStageOperations,createDemoStoryStage,evaluateStoryStage,transferDefaults} from "../shared/story-stage";
import {transferLayer} from "../client/src/story-stage/transfer-layer";
const cue={...transferDefaults,id:"glow",from:"marker",to:"actor",start:1,end:4};
test("苔青实际渲染装配使用主仓库短围巾与新版面部",()=>{
 const doc=createDemoStoryStage(),actor=doc.objects.find(o=>o.id==="actor")!;
 actor.actor_look={kind:"line-art",surface:"storybook",persona:"moss",character:"human",stroke:.004,ink:"#25333c"};
 const scene=new T.Scene(),art=createStoryStageArt(scene,"#ffffff");
 const node=art.build(evaluateStoryStage(doc,2).objects.find(o=>o.id==="actor")!);
 node.pose?.("idle",2);
 for(const name of ["forma-moss-short-scarf","scarf-wrap","scarf-short-end","scarf-long-end","scarf-fold-knot"])expect(node.object.getObjectByName(name)).toBeDefined();
 const names:string[]=[];node.object.traverse(o=>names.push(o.name));
 expect(names.some(s=>s.endsWith("-sclera"))).toBe(true);
 node.dispose?.();art.dispose();
});
test("局部更新不改镜头与动作，拒绝冲突与引用失效",()=>{
 const doc=createDemoStoryStage();
 const next=applyStoryStageOperations(doc,[{kind:"set_transfer",id:"glow",changes:{from:"marker",to:"actor",start:1,end:4}},{kind:"set_transfer",id:"glow",changes:{arc:2}}]);
 expect(next.transfers).toEqual([{...cue,arc:2}]);expect(next.camera).toEqual(doc.camera);expect(next.objects).toEqual(doc.objects);
 expect(()=>applyStoryStageOperations(next,[{kind:"remove_object",id:"actor"}])).toThrow();
 expect(()=>applyStoryStageOperations(next,[{kind:"set_transfer",id:"second",changes:{from:"actor",to:"post",start:4,end:6}}])).toThrow();
 expect(()=>applyStoryStageOperations(next,[{kind:"set_transfer",id:"glow",changes:{end:7}}])).toThrow();
});
test("粒子忽略隐藏网格，倒拖复现，恢复原始可见性，释放资源",()=>{
 const scene=new T.Scene(),a=new T.Mesh(new T.BoxGeometry()),b=new T.Mesh(new T.SphereGeometry());
 const hidden=new T.Mesh(new T.SphereGeometry(100));hidden.visible=false;b.add(hidden);
 const fx=transferLayer(scene,new Map([["marker",{object:a}],["actor",{object:b}]]));
 function draw(time:number){const undo:Array<()=>void>=[];fx.update([cue],time);fx.paint(undo);const vis=[a.visible,b.visible];undo.reverse().forEach(f=>f());return vis}
 expect(draw(0)).toEqual([true,false]);expect(draw(4)).toEqual([false,true]);
 draw(3.5);const read=()=>Array.from((scene.children[0] as T.Points).geometry.getAttribute("position").array);
 const points=read();expect(Math.max(...points)).toBeLessThan(4);draw(2);draw(3.5);expect(read()).toEqual(points);
 expect(a.visible&&b.visible).toBe(true);fx.dispose();expect(scene.children.length).toBe(0);
});
