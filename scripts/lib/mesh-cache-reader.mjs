import { createReadStream } from "node:fs";
// Renderer-side adapter. A caller must supply real frame rendering and wait for its encoder.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export async function renderMeshCache({cache, ref, output, receipt, draw, finish}) {
  const manifestBytes=await readFile(cache);
  const spec=JSON.parse(manifestBytes.toString("utf8"));
  if(spec.format!=="forma.mesh-cache@1" || spec.start_frame!==0 || !Number.isSafeInteger(spec.fps) || spec.fps<1 ||
    !Array.isArray(spec.frames) || !spec.frames.length || spec.frames.length>600)
    throw Error("未知网格缓存格式");
  const observed=[];
  for(const [index,frame] of spec.frames.entries()){
    if(!/^[a-z0-9][a-z0-9_.-]{0,123}\.glb$/i.test(frame.file))throw Error("无效网格缓存文件名");
    const bytes=await readFile(resolve(dirname(cache),frame.file));
    const digest=hash(bytes);
    if(digest!==frame.sha256)throw Error("渲染读取的缓存帧已变化："+frame.file);
    await draw(bytes,{index,frame:index+spec.start_frame,fps:spec.fps});
    observed.push(digest);
  }
  await finish();
  const mediaHash=createHash("sha256");
  let size=0;
  for await (const chunk of createReadStream(output)) { mediaHash.update(chunk); size+=chunk.length; }
  if(!size)throw Error("缓存渲染未生成成片");
  const proof={format:"forma.mesh-cache-render@1", input:ref, cache_sha256:hash(manifestBytes),
    frame_sha256:observed, output_sha256:mediaHash.digest("hex")};
  await writeFile(receipt,JSON.stringify(proof,null,2)+"\n",{flag:"wx"});
  return proof;
}
