import {resolve,join} from "node:path";
import {readFileSync,writeFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {compileStoryEventTrack} from "../../shared/story-event-track";
import {evaluateStoryStage,storyStageSchema} from "../../shared/story-stage";
import {verifyVideoOutput,probeStreams,runFfmpeg} from "../../scripts/lib/video-output.mjs";
const root=resolve(import.meta.dir,"../.."),audit=resolve(root,"work/event-track-validation");
const out=resolve(process.argv[2]??join(audit,"render-evidence-native.json"));
if(existsSync(out))throw Error("证据文件已存在，请使用新路径");
const read=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const revision=read(join(audit,"revision-evidence.json"));
const variants:Record<string,any>={};
const source={storybook:"storybook/run-1/native-storybook.mp4",paper:"paper/paper-collage.mp4",motion:"motion/native-output/scene.mp4"};
for(const v of revision.versions){
 const d=join(root,"work/event-track-"+v.folder),f=join(d,"event-track.json"),track=read(f),tape=read(join(d,"compiled-event-tape.json"));
 if(sha(f)!==v.trackSha256||tape.track_sha256!==v.trackSha256||sha(join(d,"frozen-pack.json"))!==v.packSha256)throw Error("源指纹不同");
 const c=compileStoryEventTrack(track);
 const clips:Record<string,any>={};
 for(const [k,rel] of Object.entries(source)){
  const clip=join(d,rel),media=await verifyVideoOutput(clip,{width:1280,height:720,fps:24,frames:360}),probe=await probeStreams(clip);
  if(probe.streams.length!==1||probe.streams[0].codec_name!=="h264")throw Error("规格或音轨不同："+k);
  await runFfmpeg(["-v","error","-xerror","-nostdin","-i",clip,"-f","null","-"]);
  clips[k]={...media,sha256:sha(clip),audio:0,codec:"h264",decodePassed:true};
 }
 const storyProof=read(join(d,"storybook/run-1/evidence.json")),paperProof=read(join(d,"paper/evidence.json")),motionProof=read(join(d,"motion/native-output/report.json"));
 if(storyProof.eventTrackSha256!==v.trackSha256||paperProof.event_track_sha256!==v.trackSha256||storyProof.releaseFrame!==v.releaseFrame||paperProof.release_frame!==v.releaseFrame||
    storyProof.sha256!==clips.storybook.sha256||paperProof.video_sha256!==clips.paper.sha256||motionProof.drawn_frames!==360||motionProof.scene!=="event-track-"+v.folder+"-workonly")
  throw Error("原生出片回执与当前修订不符");
 const stage=storyStageSchema.parse(read(join(d,"storybook/run-1/stage.json")));
 const poses=evaluateStoryStage(stage,226/c.track.fps).objects,fly=poses.find(o=>o.id==="firefly")!,jar=poses.find(o=>o.id==="jar")!;
 const delta=fly.position.map((n,i)=>n-jar.position[i]!);
 const sceneAt226={flyPosition:fly.position,jarPosition:jar.position,flyToJarOrigin:Math.hypot(...delta),flyScale:fly.scale};
 const relations=read(join(d,"paper/anchor-evidence.json"));
 const flyBound=relations.checks.find((x:any)=>x.id==="fly-in-jar");if(relations.checks.some((x:any)=>x.failed_frames!==0))throw Error("纸艺实际关系检查失败");
 variants[v.folder]={track,trackSha256:v.trackSha256,release:{frame:c.eventFrame("release"),end:c.eventEnd("release")},frame226:c.at(226).state,storyStageAt226:sceneAt226,paperBound:flyBound,clips};
}
const base=variants.base,delay=variants.delay;
const patched=JSON.parse(JSON.stringify(base.track));
patched.events.find((e:any)=>e.id==="release").frame=232;
if(JSON.stringify(patched)!==JSON.stringify(delay.track)||base.frame226["fly-container"]!==null||delay.frame226["fly-container"]!=="jar"||delay.paperBound.tested_frames-base.paperBound.tested_frames!==12||!(base.storyStageAt226.flyToJarOrigin>delay.storyStageAt226.flyToJarOrigin))
 throw Error("单事件跨路线变化证据不一致");
for(const route of Object.keys(source))if(base.clips[route].sha256===delay.clips[route].sha256)throw Error("改动前后同一视频字节："+route);
writeFileSync(out,JSON.stringify({oneEventOnly:true,variants,paperBoundFrames:{base:base.paperBound.tested_frames,delay:delay.paperBound.tested_frames,zeroFailed:true},limitations:"此验证绑定实际原生媒体及语义轨，不将光晕或模型抓握视为真实物理结果。画面审美仍需人审。"},null,2));
console.log(JSON.stringify({baseRelease:base.release.frame,delayRelease:delay.release.frame,paperBoundFrames:[base.paperBound.tested_frames,delay.paperBound.tested_frames],nativeStoryStageAt226:[base.storyStageAt226,delay.storyStageAt226],sixDecoded:true},null,2));
