import {expect,test} from "bun:test";
import {taskIndex} from "../scripts/lib/task-index.mjs";
import {parseDirectorArgs} from "../scripts/director-args.mjs";
import {Actions} from "../server/src/actions";

test("task lookup follows catalog pages and reaches all ten action schemas",async()=>{
 expect(parseDirectorArgs(["index","--tasks"])).toEqual({command:"index",tasks:true});
 expect(()=>parseDirectorArgs(["index","--tasks","--other"])).toThrow();
 const names=Object.keys(Actions);
 const index=await taskIndex(async(path:string)=>{
  const params=new URL(path,"http://localhost").searchParams;
  const start=Number(params.get("offset")),end=start+Number(params.get("limit"));
  return Response.json({actions:names.slice(start,end).map(name=>({name})),nextOffset:end<names.length?end:null});
 });
 expect(new Set(index.tasks.map((t:{goal:string})=>t.goal)).size).toBe(10);
 for(const task of index.tasks){
  expect(task.registered).toBe(true);
  expect(parseDirectorArgs(task.lookup)).toMatchObject({command:"actions",name:task.action});
 }
});
test("unavailable actions have no command and broken pagination stops",async()=>{
 const unavailable=async()=>{throw Error("offline");};
 const index=await taskIndex(async()=>Response.json({actions:[]}),unavailable);
 expect(index.capabilities).toMatchObject({unavailable:true});
 expect(index.tasks[0]).toMatchObject({registered:false,lookup:null});
 await expect(taskIndex(async()=>Response.json({actions:[],nextOffset:0}),unavailable)).rejects.toThrow("分页");
});
