import { test, expect } from "bun:test";
import { planVideoExport, videoExportSize, videoQualities } from "../shared/export-timing.mjs";
import { VideoExports } from "../server/src/video-export";

test("五档重渲染保持时长和编辑时钟，原片转码只缩小并适配横竖屏",()=>{
  const timeline={fps:30,total:90};
  for (const quality of Object.keys(videoQualities) as (keyof typeof videoQualities)[]) {
    const {width,height}=videoQualities[quality];
    expect(planVideoExport(timeline,{quality,orientation:"vertical",fps:60})).toMatchObject({
      width:height,height:width,frames:180,duration_seconds:3,timeline_frames:90,
    });
    expect(videoExportSize(3840,2160,quality)).toEqual({width,height});
    expect(videoExportSize(2160,3840,quality)).toEqual({width:height,height:width});
    expect(videoExportSize(320,240,quality)).toEqual({width:320,height:240});
  }
  expect(videoExportSize(1920,1920,"720p")).toEqual({width:720,height:720});
  expect(videoExportSize(721,405,"1080p")).toEqual({width:720,height:404});
  expect(planVideoExport(timeline,{fps:30,orientation:"wide"})).toMatchObject({width:1920,height:1080});
  expect(timeline).toEqual({fps:30,total:90});
});

test("只接受执行单内的当前批次视频，拒绝越界路径与未知品质",async()=>{
  const service=new VideoExports({data:".",deliverables:".",viz3d:".",call:async()=>({
    runs:[{id:1,batches:[{id:"a",outputs:[{ref:"deliverables/a.mp4"}]}]}],
  })});
  const source={batch_id:"b",ref:"deliverables/a.mp4"};
  const body={op:"start",quality:"720p",run_id:1,source};
  await expect(service.handle(body)).rejects.toThrow("指定批次");
  await expect(service.handle({...body,quality:"900p"})).rejects.toThrow();
  await expect(service.handle({...body,source:{...source,ref:"deliverables/../data/a.mp4"}})).rejects.toThrow();
  expect(service.file("unknown")).toBeUndefined();
});
