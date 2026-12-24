import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createReadStream,statSync,readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
const manifest=JSON.parse(readFileSync(new URL("./manifest.json",import.meta.url),"utf8"));
export async function verify(file){
  assert.equal(statSync(file).size,manifest.bytes,"母版文件长度不一致");
  const hash=createHash("sha256");
  for await(const part of createReadStream(file))hash.update(part);
  assert.equal(hash.digest("hex"),manifest.sha256,"母版哈希不一致");
  const probe=spawnSync("ffprobe",["-v","error","-show_streams","-show_format","-of","json",file],{encoding:"utf8"});
  if(probe.status!==0)throw Error("ffprobe失败："+probe.stderr);
  const data=JSON.parse(probe.stdout), v=data.streams.find(s=>s.codec_type==="video"),a=data.streams.find(s=>s.codec_type==="audio");
  assert.equal(v.width,manifest.width);assert.equal(v.height,manifest.height);
  assert.equal(v.avg_frame_rate,manifest.fps+"/1");assert.equal(+v.nb_frames,manifest.frames);
  assert.equal(+data.format.duration,manifest.duration_seconds);
  assert.equal(a.codec_name,manifest.audio.codec);assert.equal(+a.sample_rate,manifest.audio.sample_rate);assert.equal(a.channels,manifest.audio.channels);
  const decode=spawnSync("ffmpeg",["-v","error","-xerror","-i",file,"-f","null","-"],{encoding:"utf8"});
  if(decode.status!==0)throw Error("完整解码失败："+decode.stderr);
  return {width:v.width,height:v.height,fps:manifest.fps,frames:+v.nb_frames,duration_seconds:+data.format.duration,sha256:manifest.sha256};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(!process.argv[2])throw Error("用法：node verify.mjs <最终母版MP4>");
  console.log(JSON.stringify(await verify(process.argv[2])));
}
