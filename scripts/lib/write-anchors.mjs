import { sketchAnchors } from "../../shared/sketch-anchors.mjs";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export async function writeAnchors(file,run,fps,count,sampleFrame){
  function* anchors(){
    yield JSON.stringify({run,fps}).slice(0,-1)+',"frames":[';
    for(let i=0;i<count;i++)yield (i?",":"")+JSON.stringify(sketchAnchors(sampleFrame(i)));
    yield "]}";
  }
  await pipeline(Readable.from(anchors()),createWriteStream(file,{flags:"wx"}));
}
