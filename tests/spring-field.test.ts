import {test,expect} from "bun:test";
import {Scene} from "three";
import {applyStoryStageOperations,createDemoStoryStage,springDefault,storyStageSchema} from "../shared/story-stage";
import {spring} from "../client/src/story-stage/spring";

test("旧场景默认关闭，场景更新与 JSON 往返保留参数",()=>{
 const old=createDemoStoryStage();
 expect(storyStageSchema.parse(old).spring).toBeUndefined();
 const fx={...springDefault,mode:"方形" as const,x:3,reverse:true};
 const next=applyStoryStageOperations(old,[{kind:"update_scene",changes:{spring:fx}}]);
 expect(storyStageSchema.parse(JSON.parse(JSON.stringify(next))).spring).toEqual(fx);
 expect(old.spring).toBeUndefined();
 for(const bad of [{x:9},{wind:-1},{width:0},{start:.7,end:.71},{mode:"其他"}])
  expect(storyStageSchema.safeParse({...old,spring:{...fx,...bad}}).success).toBe(false);
});
test("场景原点及三种波形、逆向时序和释放",()=>{
 const scene=new Scene(),env=spring(scene);
 env.update(undefined,0,6);
 expect(env.root.visible).toBe(false);
 for(const mode of ["圆形","方形","横扫"] as const){
  const s={...springDefault,mode,x:4,z:-2,style:"月夜" as const};
  const first=env.update(s,0,6);
  expect(first?.night).toBe(true);
  expect(env.root.visible).toBe(true);
  const n=env.root.children.length;
  expect(env.update({...s,reverse:true},6,6)).toEqual(first);
  expect(env.root.children.length).toBe(n);
 }
 env.update(springDefault,1,6);
 expect(env.root.visible).toBe(false);
 env.dispose();expect(scene.children.length).toBe(0);
});
