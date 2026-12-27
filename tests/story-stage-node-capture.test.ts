import {expect,test} from "bun:test";
import {captureStoryStageFramesViaNode,decodeStoryFrameMessage} from "../scripts/lib/story-stage-node-capture.mjs";
import {createEmptyStoryStage,type StoryStage} from "../shared/story-stage";

const sample=Buffer.alloc(33);
Buffer.from("89504e470d0a1a0a","hex").copy(sample);
test("Node capture frame messages require exact index, canonical PNG and bounded warnings",()=>{
  const valid={index:0,png:sample.toString("base64"),warnings:["简化材质"]};
  expect(decodeStoryFrameMessage(JSON.stringify(valid),0).bytes).toEqual(sample);
  expect(()=>decodeStoryFrameMessage(JSON.stringify(valid),1)).toThrow();
  expect(()=>decodeStoryFrameMessage(JSON.stringify({...valid,png:"YWJj"}),0)).toThrow();
  expect(()=>decodeStoryFrameMessage(JSON.stringify({...valid,warnings:["x".repeat(151)]}),0)).toThrow();
  expect(()=>decodeStoryFrameMessage(JSON.stringify({...valid,path:"C:/alien"}),0)).toThrow();
});
test("Node worker rejects a malformed frozen stage before browser launch",async()=>{
  const controller=new AbortController();
  await expect(captureStoryStageFramesViaNode({base:"http://127.0.0.1:1",stage:{} as StoryStage,fps:12,frames:12,signal:controller.signal},async()=>{throw Error("unexpected frame")})).rejects.toThrow("Node 影棚捕获失败");
});
test("an already cancelled capture does not begin a child process",async()=>{
  const controller=new AbortController();controller.abort(Error("取消试样"));
  await expect(captureStoryStageFramesViaNode({base:"http://127.0.0.1:1",stage:createEmptyStoryStage(),fps:12,frames:72,signal:controller.signal},async()=>{})).rejects.toThrow("取消试样");
});
