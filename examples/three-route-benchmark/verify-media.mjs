// Independent post-render media and exact receipt check for all three authored routes.
import {resolve,dirname,join,relative,isAbsolute,sep} from "node:path";
import {readFile,writeFile,realpath,stat} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fileURLToPath,pathToFileURL} from "node:url";
import {verifyVideoOutput,probeStreams,runFfmpeg} from "../../scripts/lib/video-output.mjs";
const hash=async(path)=>createHash("sha256").update(await readFile(path)).digest("hex");
export async function inspectFilm(path,expected={width:1280,height:720,fps:24,frames:360}){
 const media=await verifyVideoOutput(path,expected);
 const probe=await probeStreams(path);
 if(probe.streams?.length!==1||probe.streams[0].codec_type!=="video"||probe.streams[0].codec_name!=="h264")throw Error("基准必须为单 H.264 视频轨、静音："+path);
 // Verify decoding independent of the metadata and original native renderer.
 await runFfmpeg(["-v","error","-nostdin","-i",path,"-f","null","-"]);
 return {...media,sha256:await hash(path),audioStreams:0,codec:"h264",fullDecode:true};
}
function staysInside(root,path){const rel=relative(root,path);return rel!==""&&rel!==".."&&!rel.startsWith(".."+sep)&&!isAbsolute(rel);}
export async function verifyRoutes(base,manifest){
 const root=await realpath(base),used={storybook:"forma-route-storybook-3d",paper:"forma-route-paper-bake-2d",motion:"forma-choreography"};
 if(!Array.isArray(manifest)||manifest.length!==3||new Set(manifest.map(r=>r?.route)).size!==3)throw Error("基准须包含三条不同路线");
 const result=[];
 for(const route of manifest){
  if(!Object.hasOwn(used,route.route)||JSON.stringify(route.used)!==JSON.stringify([used[route.route]])||!Array.isArray(route.files)||route.files.length>20||new Set(route.files.map(f=>f.name)).size!==route.files.length)throw Error("路线或文件项不合法");
  for(const f of route.files){
   if(typeof f.path!=="string"||isAbsolute(f.path)||f.path.split(/[\\/]/).some(part=>part===".."||!part)||typeof f.name!=="string"||!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,120}$/.test(f.name))throw Error("文件必须位于基准工作目录且名称安全");
   const path=await realpath(resolve(root,f.path));if(!staysInside(root,path)||!(await stat(path)).isFile())throw Error("证据路径不在基准目录内："+f.path);
  }
  const source=route.files.find(f=>f.name==="film.mp4"),receipt=route.files.find(f=>f.name==="evidence.json");
  if(!source||!receipt)throw Error("必须提供真实影片与原始回执："+route.route);
  const path=resolve(base,source.path), proof=JSON.parse(await readFile(resolve(base,receipt.path),"utf8"));
  const media=await inspectFilm(path);
  const expected=route.route==="motion"?proof.officialNativeCLI?.sha256:route.route==="paper"?proof.video_sha256:proof.sha256;
  if(!expected||media.sha256!==expected)throw Error("原始渲染回执与本次交付字节不一致："+route.route);
  result.push({route:route.route,source:source.path,...media});
 }
 return result;
}
// A new native motion rerender can bind its actual official CLI report; never
// re-use an old isolated harness hash as proof of the newly rendered film.
export async function bindNativeMotion(base){
 const d=join(base,"motion"),report=JSON.parse(await readFile(join(d,"native-output/report.json"),"utf8"));
 if(report.scene!=="benchmark-night-workonly"||report.drawn_frames!==360||report.range?.[0]!==0||report.range?.[1]!==360)throw Error("原生 CLI 实际报告不覆盖完整影片");
 const media=await inspectFilm(join(d,"native-output/scene.mp4"));
 const proof=JSON.parse(await readFile(join(d,"evidence.json"),"utf8"));
 proof.officialNativeCLI={report,sha256:media.sha256,independentFullDecode:true,filename:"native-output/scene.mp4"};
 await writeFile(join(d,"evidence.json"),JSON.stringify(proof,null,2)+"\n");
 return media;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const base=resolve(process.argv[2]??dirname(fileURLToPath(import.meta.url)));
 if(process.argv.includes("--bind-native-motion"))console.log(JSON.stringify(await bindNativeMotion(base)));
 else console.log(JSON.stringify(await verifyRoutes(base,JSON.parse(await readFile(join(base,"actual-routes.json"),"utf8"))),null,2));
}
