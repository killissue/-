import {createSemanticPreprocess} from "../server/src/semantic-preprocess";
import {draftReverseSegment} from "../server/src/reverse-segment";
import {receiveReference} from "../server/src/reverse-upload";
import {matchResourceStages} from "../server/src/actions/lib/resource-stage-guidance";
import {issueDraftProof} from "../server/src/actions/lib/trial-proof";
import { workerPointer,scopedContext,versionKey } from "../shared/collaboration";
import { resourceSyncStatus } from "./resource-sync";
import { packManagerFor } from "./pack-manager";
import { readMergedDesignCatalog } from "./catalog-state";
import { creationActivity } from "./creation-activity";
import { readStyleProfiles, saveStyleProfile } from "./reverse-style";
import { installRequest, installReverseSkill } from "./reverse-skill-install";
import { motionRequest } from "../server/src/motion-kit";
import { type ReviewCaseRecord, reviewCaseRecordSchema } from "../shared/review-case";
import { annotatedTracks, reverseSourceSchema, sourceMarkSchema, roiFormat } from "../shared/reverse-engineering";
import { reverseSkillPoster, prepareReversePreview, previewName, importReverseVideo, listReverseVideos, reverseVideoDir, reverseVideoFile } from "../server/src/reverse-video";
import { clientReadiness, clientUnavailable } from "./client-readiness";
import { previewRevision } from "./live-preview";
import { JointDebugLoop } from "./joint-debug-loop";
import { jointLoopRunId } from "../shared/joint-debug-loop";
import { previewFrames, type FramePreviewRunRow } from "../server/src/frame-preview";
import { designStateSchema } from "../shared/design-space";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { resolve, relative, isAbsolute, dirname } from "node:path";
import {
  authorizeMutatingRequest, classifyHttpError, controlCookie, createConcurrencyGuard, createControlToken,
  isolatedContentHeaders, isMutatingMethod, portTokenPath, REVIEW_VIDEO_EDIT_CONCURRENCY, REVIEW_VIDEO_EDIT_TIMEOUT_SEC,
  writeControlToken,
} from "./control-plane";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { z } from "zod";
import { createApplication } from "./application";
import { isSameOrigin } from "./security";
import { byteRange } from "./file-response";
import { readActionCatalog } from "./action-catalog";
import { actionGroups } from "../server/src/actions/index";
import { collectionMediaKey } from "../shared/collection";
import { musicKeyPattern } from "../shared/music-timing";
import { analyzeMusicUpload, musicDirectory } from "../server/src/music-analysis";
import {semanticSnapshot,semanticSnapshotSchema,semanticRegistrySchema,semanticForStage,type SemanticSnapshot} from "../shared/semantic-categories";
import { firstDraftRequestSchema, textAssistRequestSchema } from "../shared/text-assist";
import { draftNode, imagineProject, generateFirstDraft, generateScriptRelationGraph, generateSemanticPreprocess, generalizeLesson, reviewText, suggestCreativeOptions } from "../server/src/text-assist";
import { creativeContextSchema, lessonFeedbackSchema } from "../shared/creative-suggestions";
import { prepareVideoRevision, publishVerifiedVideo } from "./production-tools";
import { parseRunBatches, parseRunOutputs } from "../server/src/actions/lib/run";
import { sceneOutSchema } from "../server/src/actions/lib/scene";
import { reviewVideoAudioInfo } from "../server/src/review-audio-probe";
import { readReviewMailbox } from "../server/src/review-mailbox";
import { readRevisionOrigin } from "../server/src/revision-origin";
import { VideoExports } from "../server/src/video-export";
import { StoryStageExports } from "../server/src/story-stage-export";
import { runMediaJob } from "./media-jobs";
import { writeConditioningPacket } from "./story-conditioning-export";
import { validatePacketAssets } from "./media-assets";
import { writeConditioningUpload } from "./conditioning-upload";
import { probeVideoProvider, saveVideoProviderSecrets, testVideoProvider, videoProviderStatus, type VideoProviderSaveInput } from "./video-provider-status";
import {
  audioProviderStatus,
  imageProviderStatus,
  probeAudioProvider,
  probeImageProvider,
  saveAudioProviderSecrets,
  saveImageProviderSecrets,
  testAudioProvider,
  testImageProvider,
  type SyncProviderSaveInput,
} from "./sync-provider-status";
import { conditioningPacketSchema } from "../shared/media-providers";
import { renderReviewEdit, uploadReviewVideo } from "../server/src/review-video-edit";
import { revisionOriginRequest } from "../shared/revision-origin";
import { resolveTextAssistSkills, type TextAssistSkill, type TextAssistCatalogEntry } from "./text-assist-skills";

import {reverseAnalysis,sheetName} from "../server/src/reverse-analysis";
import {resourceMaintenance} from "./resource-maintenance";
import {CreativePathAssetError, importCreativePathAsset, serveCreativePathAsset} from "../server/src/creative-path-assets";
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const clientDist = resolve(root, process.env["DIRECTOR_CLIENT_DIST_DIR"] || "client/dist");
const port = Number(process.env["DIRECTOR_PORT"] || 18735);
const libraryDir = resolve(root, process.env["DIRECTOR_LIBRARY_DIR"] || "library");
const dataDirectory = process.env["FORMA_DATA_DIR"] || process.env["DIRECTOR_DATA_DIR"] || resolve(root, "data");
const packManager = packManagerFor(libraryDir, dataDirectory);
const app = await createApplication(root, dataDirectory, true, { libraryDir });
const controlToken = createControlToken();
const controlTokenFile = writeControlToken(dirname(app.databasePath), controlToken, port);
const reviewEditGuard = createConcurrencyGuard(REVIEW_VIDEO_EDIT_CONCURRENCY);
const semanticPreprocess=createSemanticPreprocess((name,args)=>app.call(name,args),async slug=>{
  const catalog=(await app.call("listCapabilities",{})).data as {capabilities:TextAssistCatalogEntry[]};
  return (await resolveTextAssistSkills([slug],catalog.capabilities,resolve(process.env["CODEX_HOME"]||resolve(homedir(),".codex"),"skills"),root,"preprocess"))?.[0];
},generateSemanticPreprocess);
const maintenance=resourceMaintenance(dirname(app.databasePath),libraryDir,async(name,args)=>(await app.call(name,args)).data);
const isolatedWithoutLibrary=Boolean(process.env["DIRECTOR_DATA_DIR"] && !process.env["DIRECTOR_LIBRARY_DIR"] &&
  resolve(root,process.env["DIRECTOR_DATA_DIR"])!==resolve(root,"data"));
async function managedAction(name:string,args:unknown){
  const result=await app.call(name,args);
  if(!isolatedWithoutLibrary)maintenance.after(name,args,result.data);
  return result;
}
const editContext = {
  data: dirname(app.databasePath),
  deliverables: resolve(root, process.env["DIRECTOR_DELIVERABLES_DIR"] || "deliverables"),
  viz3d: resolve(root, "library/试跑证据"),
  call: async (name: string, args: unknown) => (await managedAction(name, args)).data,
};
const videoExports = new VideoExports(editContext);
const storyStageExports = new StoryStageExports({data:editContext.data,library:libraryDir,base:`http://127.0.0.1:${port}`,
  readStage:project_id=>editContext.call("getStoryStage",{project_id}),
});
const jointLoop = new JointDebugLoop({
  root, data:editContext.data,
  async state(id) {
    const found=app.reader.raw.query("SELECT status FROM runs WHERE id=?").get(id) as {status:string}|null;
    if(!found) throw new Error("找不到执行单");
    const {record,current}=await editContext.call("getRunMode",{run_id:id}) as {
      record:{mode:string;updated_at:string}; current:unknown;
    };
    return {mode:record.mode,active:found.status!=="done"&&found.status!=="failed",
      token:JSON.stringify([record.updated_at,current])};
  },
});
const eventClients = new Set<ReadableStreamDefaultController<Uint8Array>>();
const encoder = new TextEncoder();
const securityHeaders = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "SAMEORIGIN" };

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { ...securityHeaders, "Cache-Control": "no-store" } });
}

function permittedPath(base: string, path: string): string | undefined {
  const full = resolve(base, path);
  const rel = relative(base, full);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith("..\\") && !rel.startsWith("../") ? full : undefined;
}

async function serveFile(base: string, path: string, request?: Request, urlPath?: string) {
  const full = permittedPath(base, path);
  if (!full) return json({ ok: false, error: "无效的文件路径" }, 400);
  const file = Bun.file(full);
  if (!await file.exists()) {
    if (urlPath?.startsWith("/guides/")) {
      const resolved = await packManager.resolve(urlPath);
      if (resolved.missing_pack) return json({ ok: false, error: "missing_pack", missing_pack: resolved.missing_pack }, 404);
      if (resolved.path) return serveFile(packManager.root, relative(packManager.root, resolved.path), request, urlPath);
    }
    return json({ ok: false, error: "文件不存在" }, 404);
  }
  const contentType = file.type || "application/octet-stream";
  const headers: Record<string, string> = { ...securityHeaders, "Content-Type": contentType, "Accept-Ranges": "bytes", "Cache-Control": path.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache", ...isolatedContentHeaders(urlPath ?? "", contentType) };
  const range = byteRange(request?.headers.get("range") ?? null, file.size);
  if (range === "invalid") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${file.size}` } });
  if (range) return new Response(request?.method === "HEAD" ? null : file.slice(range.start, range.end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${range.start}-${range.end}/${file.size}`, "Content-Length": String(range.end - range.start + 1) } });
  return new Response(request?.method === "HEAD" ? null : file, { headers: { ...headers, "Content-Length": String(file.size) } });
}

function broadcast(event: Uint8Array) {
  for (const client of eventClients) {
    try { client.enqueue(event); } catch { eventClients.delete(client); }
  }
}
function broadcastUpdate(change:unknown) {
  broadcast(encoder.encode(`data: ${JSON.stringify(change)}\n\n`));
}
// Named events bypass the query invalidation handler.
const creationEvent = (active: string[]) => encoder.encode(`event: creation\ndata: ${JSON.stringify(active)}\n\n`);
const creation = creationActivity(active => broadcast(creationEvent(active)));
app.listeners.add((keys, derived, eventId) => broadcastUpdate({ keys:keys??null, derived, eventId }));

const keepAlive = setInterval(() => {
  for (const client of eventClients) {
    try { client.enqueue(encoder.encode(": heartbeat\n\n")); } catch { eventClients.delete(client); }
  }
}, 20_000);
keepAlive.unref();
maintenance.start();

async function readReversePacket(project_id:number,folder:string) {
  const projectInfo=await editContext.call("getProject",{id:project_id,include_history_body:false}) as {project:{name:string},versions:{script?:string;version_no:number}[]};
  const layout=await editContext.call("listScenes",{project_id}) as {fps:number;scenes:z.output<typeof sceneOutSchema>[]};
  const refs=await listReverseVideos(folder);
  const direction=await editContext.call("getScriptRelationGraph",{project_id});
  const textNotes=await editContext.call("getProjectTextReview",{project_id}) as {notes:unknown[];paragraph_marks:unknown[]};
  const review=await editContext.call("listAnnotations",{project_id}) as {annotations:unknown[]};
  const cases: {id:number;status:string;title:string}[]=[];
  for (let offset=0;;offset+=100) {
    const page=await editContext.call("listReviewCases",{kind:"strength",project_id,limit:100,offset}) as {total:number;cases:typeof cases};
    cases.push(...page.cases);
    if (cases.length>=page.total || !page.cases.length) break;
  }
  const studies: {record:ReviewCaseRecord;evidence?:{available:boolean;issue?:string}}[]=[];
  for (const item of cases) {
    const data=await editContext.call("getReviewCase",{id:item.id,verify_reverse_evidence:true}) as {case:unknown;reverse_evidence?:{available:boolean;issue?:string}};
    const record=reviewCaseRecordSchema.parse(data.case);
    if (record.reverse_trial || record.observations.length) studies.push({record,evidence:data.reverse_evidence});
  }
  const transferScenes=new Set(studies.flatMap(({record})=>record.reverse_trial ? [record.reverse_trial.trial.transfer_scene_id] : []));
  const versions=[...projectInfo.versions].sort((a,b)=>b.version_no-a.version_no);
  return {
    schema:"director-reverse-distillation/v1" as const, roi_format:roiFormat, title:projectInfo.project.name,
    styles:await readStyleProfiles(folder),
    status:"draft", script:versions[0]?.script ?? "", direction,
    script_focus:textNotes.notes, paragraph_marks:textNotes.paragraph_marks, review_focus:review.annotations,
    references:refs.map(({id,title,duration})=>({id,title,duration})),
    studies:studies.map(({record,evidence})=>({id:record.id,title:record.title,observations:record.observations,
      causes:record.candidate_causes, experiments:record.experiments, strengths:record.strength_profile,
      trial:record.reverse_trial, evidence,
      status:!evidence?.available ? "draft" : record.resolution?.decision==="confirm" ? "verified" : "draft"} as const)),
    scenes:layout.scenes.filter(s=>s.carry?.reverse_source || transferScenes.has(s.slug)).map(s=>{
      const source=reverseSourceSchema.safeParse(s.carry?.reverse_source).data ?? null;
      return {id:s.slug,title:s.title,source,style_goals:{intent:s.intent,style:s.style,camera:s.camera,
        material:s.material,keep:s.keep,avoid:s.avoid},production:{motion:s.motion,sound:s.sound,...(source&&{fps:layout.fps,frames:s.dur_frames,manual_tracks:annotatedTracks(source,layout.fps,s.dur_frames,s.marks),objects:s.layers.map(({id,content,at}:{id:string;content:string;at:unknown})=>({id,content,at}))})},
        focus:s.marks.map((m:{name:string;frame:number;note:string;prompt:string;skillId?:string;source_mark?:unknown})=>{
          const anchor=sourceMarkSchema.safeParse(m.source_mark).data;
          return {name:m.name,frame:m.frame,source_second:anchor?.second ?? null,
            in_source_range:Boolean(source && anchor && anchor.id===source.id && anchor.second>=source.start && anchor.second<source.end),
            ...(anchor && {source_mark:anchor}), note:m.note,prompt:m.prompt,...(m.skillId && {skillId:m.skillId})};
        })};
    }),
    note:"导出是研究记录：单条方法的状态看 studies.status。原片标记不是用户验收，未确认或证据缺失的条目仍是草稿。",
  };
}

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  maxRequestBodySize: 80 * 1024 * 1024,
  idleTimeout: 90,
  async fetch(request, server) {
    const url = new URL(request.url);
    try {
      if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(url.host)) return json({ ok: false, error: "请求主机不匹配" }, 403);
      if (isMutatingMethod(request.method) && !authorizeMutatingRequest(request, controlToken))
        return json({ ok: false, error: "缺少或无效的本地控制令牌" }, 401);
      if (url.pathname.startsWith("/api/creative-path-assets/") && (request.method === "GET" || request.method === "HEAD")) {
        if (request.headers.get("sec-fetch-site") === "cross-site")
          return json({ok:false,error:"素材仅供本机 Forma 使用"},403);
        return await serveCreativePathAsset(editContext.data,url.pathname.slice("/api/creative-path-assets/".length),request)
          ?? json({ok:false,error:"素材原件未找到"},404);
      }
      const stageExport = /^\/api\/story-stage-export\/([a-f0-9-]{36})\.mp4$/.exec(url.pathname);
      if(stageExport?.[1]&&(request.method==="GET"||request.method==="HEAD")){
        if(request.headers.get("sec-fetch-site")==="cross-site")return json({ok:false,error:"视频仅供本机 Forma 下载"},403);
        const file=storyStageExports.file(stageExport[1]);
        if(!file)return json({ok:false,error:"影棚导出未完成或已过期"},404);
        const response=await serveFile(dirname(file),stageExport[1]+".mp4",request);
        if(response.ok)response.headers.set("Content-Disposition","attachment");
        return response;
      }
      const exported = /^\/api\/video-export\/([a-f0-9-]{36})\.mp4$/.exec(url.pathname);
      if (exported?.[1] && (request.method === "GET" || request.method === "HEAD")) {
        const file = videoExports.file(exported[1]);
        if (!file) return json({ok:false,error:"导出未完成或已过期"},404);
        const response = await serveFile(dirname(file), exported[1]+".mp4", request);
        if (response.ok) response.headers.set("Content-Disposition", "attachment");
        return response;
      }
      if(request.method==="GET" && url.pathname==="/api/resource-maintenance")return json({ok:true,data:maintenance.status()});
      if(request.method==="GET" && url.pathname==="/api/video-provider")return json({ok:true,data:videoProviderStatus(editContext.data)});
      if(request.method==="GET" && url.pathname==="/api/audio-provider")return json({ok:true,data:audioProviderStatus(editContext.data)});
      if(request.method==="GET" && url.pathname==="/api/image-provider")return json({ok:true,data:imageProviderStatus(editContext.data)});
      if(request.method==="GET" && url.pathname==="/api/story-stage-conditioning"){
        const projectId = Number(url.searchParams.get("project"));
        if (!Number.isSafeInteger(projectId) || projectId < 1) return json({ok:false,error:"项目无效"},400);
        const packetPath = resolve(editContext.deliverables, "project-" + projectId, "conditioning", "packet.json");
        if (!existsSync(packetPath)) return json({ok:true,data:{packet:null}});
        const packet = conditioningPacketSchema.parse(JSON.parse(readFileSync(packetPath, "utf8")));
        return json({ok:true,data:{packet, packet_path:"packet.json", preview_base:"/deliverables/project-" + projectId + "/conditioning/"}});
      }
      const reversePath = url.pathname === "/api/reverse-video" || url.pathname === "/api/reverse-video/file" || url.pathname === "/api/reverse-video/export";
      const reverseFolder = () => {
        const projectId=Number(url.searchParams.get("project"));
        if (!Number.isSafeInteger(projectId) || projectId<1) throw new Error("逆向工程项目无效");
        const project=app.reader.raw.query("SELECT project_mode, created_at FROM projects WHERE id=?").get(projectId) as {project_mode:string;created_at:number}|null;
        if (project?.project_mode!=="reverse") throw new Error("只允许在视频逆向工程中导入和读取参考片");
        return reverseVideoDir(editContext.data,projectId,project.created_at);
      };
      if (reversePath && (request.method==="GET" || request.method==="HEAD")) {
        const folder=reverseFolder();
        if(url.pathname==="/api/reverse-video" && url.searchParams.has("analysis")){
          const id=url.searchParams.get("analysis")!;
          const report=await reverseAnalysis(folder,id);
          if(url.searchParams.get("sheet")==="1")return serveFile(folder,sheetName(id),request);
          return json({ok:true,data:report});
        }
        if(url.pathname.endsWith("/file")) {
          const file=await reverseVideoFile(folder,url.searchParams.get("id") ?? "");
          const preview=url.searchParams.get("preview");
          if(file && preview) return serveFile(folder,previewName(url.searchParams.get("id")!,preview),request);
          return file ? serveFile(folder,file,request) : json({ok:false,error:"参考片不存在"},404);
        }
        if (url.pathname.endsWith("/export")) {
          return json({ok:true,data:await readReversePacket(Number(url.searchParams.get("project")),folder)});
        }
        const clips=await listReverseVideos(folder);
        if(url.searchParams.get("summary")==="1"){
          const data=[];
          for(const clip of clips){
            try{
              const report=await reverseAnalysis(folder,clip.id);
              data.push({...clip,analysis:{frames:report.frames,shots:report.shots.length,palette:report.palette,
                cuts:report.shots.slice(1,9).map(s=>s.start),changes:report.changes.slice(0,6)}});
            }catch{data.push({...clip,analysis:{error:"自动分析未完成，可重新请求原片分析"}})}
          }
          return json({ok:true,data});
        }
        return json({ok:true,data:clips});
      }
      if (request.method === "POST") {
        const origin = request.headers.get("origin");
        const external = !origin && !request.headers.has("sec-fetch-site") && !request.headers.has("x-director-client");
        if ((origin && !isSameOrigin(origin, url.origin)) || request.headers.get("sec-fetch-site") === "cross-site") {
          return json({ ok: false, error: "拒绝来自其他网站的写入请求" }, 403);
        }
        if (url.pathname === "/api/creative-path-assets") {
          if (!origin && request.headers.get("sec-fetch-site") !== "same-origin" && !request.headers.has("x-director-client"))
            return json({ok:false,error:"请从本机 Forma 添加素材"},403);
          if (!request.headers.get("content-type")?.startsWith("multipart/form-data;"))
            return json({ok:false,error:"请选择本地素材文件"},415);
          const file=(await request.formData()).get("file");
          if (!(file instanceof File)) return json({ok:false,error:"请选择本地素材文件"},400);
          try { return json({ok:true,data:await importCreativePathAsset(editContext.data,file)}); }
          catch (error) {
            if (error instanceof CreativePathAssetError) return json({ok:false,error:error.message},error.status);
            console.error("保存推理板素材失败",error);
            return json({ok:false,error:"没有保存素材，请检查本机存储。"},500);
          }
        }
        if (url.pathname === "/api/reverse-video" || url.pathname === "/api/reverse-video/chunk") {
          const folder=reverseFolder();
          if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return json({ok:false,error:"请选择本地参考视频"},415);
          const form=await request.formData(),file=form.get("file");
          if (!(file instanceof File)) return json({ok:false,error:"请选择本地参考视频"},400);
          const part=url.pathname.endsWith("/chunk")?await receiveReference(folder,form):null;
          if(part && !part.clip)return json({ok:true,data:part});
          const clip=part?.clip??await importReverseVideo(folder,file);
          void reverseAnalysis(folder,clip.id).then(()=>broadcastUpdate({keys:["reverse-package"]}))
            .catch(e=>console.warn("参考片预处理失败",clip.id,e.message));
          return json({ok:true,data:part??clip});
        }
        if (url.pathname === "/api/reverse-video/style") {
          if(!request.headers.get("content-type")?.startsWith("application/json")) return json({ok:false,error:"风格请求须为 JSON"},415);
          const result=await saveStyleProfile(reverseFolder(),await request.json());
          if (external) creation.pulse("projects");
          broadcastUpdate({keys:["reverse-package"]});
          return json({ok:true,data:result});
        }
        if (url.pathname === "/api/reverse-video/skill-poster") {
          if (!origin || !isSameOrigin(origin,url.origin)) return json({ok:false,error:"请从本机 Forma 预览"},403);
          const {id,second}=z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),second:z.number().nonnegative()}).parse(await request.json());
          const image=await reverseSkillPoster(reverseFolder(),id,second);
          return json({ok:true,data:image.toString("base64")});
        }
        if (url.pathname === "/api/reverse-video/install-skill") {
          if (!origin || !isSameOrigin(origin,url.origin)) return json({ok:false,error:"请从本机 Forma 安装"},403);
          if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ok:false,error:"安装请求须为 JSON"},415);
          const input=installRequest.parse(await request.json());
          const projectId = Number(url.searchParams.get("project"));
          const folder=reverseFolder();
          const packet = await readReversePacket(projectId, folder);
          return json({ok:true,data:await installReverseSkill(packet, input, projectId, editContext.call, folder)});
        }
        if (url.pathname === "/api/reverse-video/segment") {
          const folder=reverseFolder();
          if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ok:false,error:"片段请求须为 JSON"},415);
          const input=await request.json();
          const project_id=Number(url.searchParams.get("project"));
          const {fps}=await editContext.call("listScenes",{project_id}) as {fps:number};
          const {scene,warnings}=await draftReverseSegment(root,folder,fps,input);
          const result=await editContext.call("upsertScene",{project_id,...scene});
          return json({ok:true,data:result,warnings});
        }
        if (url.pathname === "/api/music-analysis") {
          if(!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return json({ok:false,error:"请选择本地音频文件"},415);
          return json({ok:true,data:await analyzeMusicUpload(root,dirname(app.databasePath),request)});
        }
        if (url.pathname === "/api/review-video-upload") {
          if (request.headers.get("content-type") !== "application/octet-stream") return json({ ok: false, error: "请选择视频素材" }, 415);
          return json({ ok: true, data: await uploadReviewVideo(request, url, editContext) });
        }
        if (url.pathname === "/api/pack-import") {
          if (!request.headers.get("content-type")?.startsWith("multipart/form-data;"))
            return json({ ok: false, error: "请选择本地 zip 资源包" }, 415);
          const form = await request.formData();
          const file = form.get("file");
          const pack_id = String(form.get("pack_id") ?? "");
          const version = form.get("version") ? String(form.get("version")) : undefined;
          if (!(file instanceof File) || !/\.zip$/i.test(file.name) || !file.size)
            return json({ ok: false, error: "请选择非空的 zip 资源包" }, 400);
          const bytes = Buffer.from(await file.arrayBuffer());
          try {
            const result = await app.call("importPack", {
              pack_id, version, archive_base64: bytes.toString("base64"),
            });
            return json({ ok: true, data: result.data });
          } catch (error) {
            return json({ ok: false, error: error instanceof Error ? error.message : "资源包导入失败" }, 400);
          }
        }
        if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ ok: false, error: "请求必须使用 JSON" }, 415);
        if (url.pathname === "/api/reverse-video/preview") {
          const folder=reverseFolder();
          const {id,format}=z.strictObject({id:z.string().regex(/^[a-f0-9]{64}$/),format:z.enum(["mp4","webm"])}).parse(await request.json());
          await prepareReversePreview(folder,id,format);
          return json({ok:true,data:{format}});
        }
        if (url.pathname === "/api/reverse-video/motion") {
          return json({ok:true,data:await motionRequest(reverseFolder(),Number(url.searchParams.get("project")),await request.json(),editContext.call)});
        }
        if (url.pathname === "/api/debug-joint-loop") {
          return json({ok:true,data:await jointLoop.command(await request.json())});
        }
        if(url.pathname==="/api/context-hub"){
          if(!request.headers.get("content-type")?.startsWith("application/json"))return json({ok:false,error:"需要 JSON 请求"},415);
          const {contextHub}=await import("./context-hub");
          return json({ok:true,data:contextHub(app.raw,await request.json(),libraryDir)});
        }
        if (url.pathname === "/api/live-preview") {
          const input=await request.json();
          const data=await previewRevision(input,{root,data:editContext.data,identity(id) {
            const row=app.reader.raw.query("SELECT project_id, created_at, task_pack_json FROM runs WHERE id=?").get(id);
            return row ? JSON.stringify(row) : null;
          }});
          if(input.action==="save") broadcastUpdate({keys:["live-preview"]});
          return json({ok:true,data});
        }
        if (url.pathname === "/api/frame-preview") {
          server.timeout(request, 25);
          const data = await previewFrames(await request.json(), {
            root,
            findRun: id => app.reader.raw.query("SELECT project_id, task_pack_json, batches_json, outputs_json FROM runs WHERE id = ?").get(id) as FramePreviewRunRow|null,
            readSketch: async (project, id, revision) => {
              const row = (revision === undefined
                ? app.reader.raw.query("SELECT state_json FROM design_revisions WHERE project_id = ? ORDER BY revision DESC LIMIT 1").get(project)
                : app.reader.raw.query("SELECT state_json FROM design_revisions WHERE project_id = ? AND revision = ?").get(project,revision)) as {state_json:string}|null;
              const draft = row && designStateSchema.parse(JSON.parse(row.state_json)).sketches?.find(item=>item.id===id && (revision===undefined || item.revision===revision));
              if(!draft) throw new Error("找不到指定草图版本");
              return draft;
            },
          });
          return json({ok:true,data});
        }
        if(url.pathname==="/api/story-stage-export"){
          return json({ok:true,data:await storyStageExports.handle(await request.json())});
        }
        if(url.pathname==="/api/video-provider"){
          const body = await request.json() as VideoProviderSaveInput & { test?: boolean; probe?: boolean };
          if (body.probe) return json({ ok: true, data: await probeVideoProvider(editContext.data) });
          if (body.test) return json({ ok: true, data: await testVideoProvider(editContext.data) });
          return json({ ok: true, data: saveVideoProviderSecrets(editContext.data, body) });
        }
        if(url.pathname==="/api/audio-provider"){
          const body = await request.json() as SyncProviderSaveInput & { test?: boolean; probe?: boolean };
          if (body.probe) return json({ ok: true, data: await probeAudioProvider(editContext.data) });
          if (body.test) return json({ ok: true, data: await testAudioProvider(editContext.data) });
          const { test: _test, probe: _probe, ...patch } = body;
          return json({ ok: true, data: saveAudioProviderSecrets(editContext.data, patch) });
        }
        if(url.pathname==="/api/image-provider"){
          const body = await request.json() as SyncProviderSaveInput & { test?: boolean; probe?: boolean };
          if (body.probe) return json({ ok: true, data: await probeImageProvider(editContext.data) });
          if (body.test) return json({ ok: true, data: await testImageProvider(editContext.data) });
          const { test: _test, probe: _probe, ...patch } = body;
          return json({ ok: true, data: saveImageProviderSecrets(editContext.data, patch) });
        }
        if(url.pathname==="/api/story-stage-conditioning-assets"){
          const body = await request.json() as { project_id: number; files: { name: string; data_url: string }[] };
          if (!Number.isSafeInteger(body.project_id) || body.project_id < 1) throw new Error("项目无效");
          if (!Array.isArray(body.files) || !body.files.length || body.files.length > 4) throw new Error("请提交 1 到 4 张条件静帧");
          const artifact_root = resolve(editContext.deliverables, "project-" + body.project_id, "conditioning");
          const assets = [];
          for (const file of body.files) assets.push(await writeConditioningUpload(artifact_root, file.name, file.data_url));
          return json({ ok: true, data: { assets } });
        }
        if(url.pathname==="/api/story-stage-conditioning"){
          const body = await request.json() as {
            project_id: number; stage_revision: number; start_sec: number; end_sec: number;
            contains_local_only?: boolean; shot_id?: string; pass?: "clay"|"beauty";
            start_frame?: Parameters<typeof writeConditioningPacket>[0]["start_frame"];
            end_frame?: Parameters<typeof writeConditioningPacket>[0]["end_frame"];
            guide_video?: Parameters<typeof writeConditioningPacket>[0]["guide_video"];
            camera_summary?: Parameters<typeof writeConditioningPacket>[0]["camera_summary"];
          };
          const artifact_root = resolve(editContext.deliverables, "project-" + body.project_id, "conditioning");
          const written = await writeConditioningPacket({
            artifact_root,
            stage_revision: body.stage_revision,
            start_sec: body.start_sec,
            end_sec: body.end_sec,
            contains_local_only: body.contains_local_only === true,
            ...(body.shot_id ? { shot_id: body.shot_id } : {}),
            ...(body.pass ? { pass: body.pass } : {}),
            ...(body.start_frame ? { start_frame: body.start_frame } : {}),
            ...(body.end_frame ? { end_frame: body.end_frame } : {}),
            ...(body.guide_video ? { guide_video: body.guide_video } : {}),
            ...(body.camera_summary ? { camera_summary: body.camera_summary } : {}),
          });
          await validatePacketAssets(artifact_root, written.packet.assets);
          return json({ ok: true, data: { packet: written.packet, packet_path: "packet.json" } });
        }
        if(url.pathname==="/api/media-jobs"){
          const body = await request.json() as {
            project_id: number; packet_path?: string; allow_local_only_upload?: boolean; force_reroll?: boolean; seed?: number;
          };
          const artifact_root = resolve(editContext.deliverables, "project-" + body.project_id, "conditioning");
          const data = await runMediaJob(editContext.data, {
            project_id: body.project_id,
            packet_path: body.packet_path ?? "packet.json",
            artifact_root,
            allow_local_only_upload: body.allow_local_only_upload,
            force_reroll: body.force_reroll,
            seed: body.seed,
          }, async ({ url: providerUrl, apiKey, packet, seed }) => {
            const response = await fetch(providerUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: "Bearer " + apiKey },
              body: JSON.stringify({ packet, seed, idempotency_key: packet.packet_sha256 }),
            });
            if (!response.ok) throw new Error("外部视频提供方拒绝了请求");
            return await response.json() as { job_id: string; status: "queued" | "ready"; output_rel_path?: string };
          });
          return json({ ok: true, data });
        }
        if (url.pathname === "/api/video-export") {
          return json({ok:true,data:await videoExports.handle(await request.json())});
        }
        if (url.pathname === "/api/review-video-edit") {
          if (!reviewEditGuard.tryAcquire()) return json({ ok: false, error: "审片修改正在进行，请稍后再试" }, 429);
          server.timeout(request, REVIEW_VIDEO_EDIT_TIMEOUT_SEC);
          try {
            return json({ ok: true, data: await renderReviewEdit(await request.json(), editContext) });
          } finally {
            reviewEditGuard.release();
          }
        }
        if (url.pathname === "/api/prepare-video-revision" || url.pathname === "/api/publish-verified-video") {
          server.timeout(request, 300);
          const input: unknown = await request.json();
          const context = { endpoint: `http://127.0.0.1:${port}`,
            call: editContext.call };
          const handler = url.pathname === "/api/prepare-video-revision" ? prepareVideoRevision : publishVerifiedVideo;
          const publish = () => handler(input, context);
          return json({ ok: true, data: external ? await creation.during("runs", publish) : await publish() });
        }
        if (url.pathname === "/api/collaboration-draft") {
          server.timeout(request,50);
          const {token,trial_key,localIdea,...pointer}=workerPointer.extend({token:versionKey,trial_key:versionKey.optional(),localIdea:z.literal(true).optional()}).parse(await request.json());
          const current=scopedContext.parse((await app.call("getCollaborationContext",pointer)).data);
          if((localIdea&&pointer.trial) || current.trial_key!==trial_key || current.waiting.length || current.token!==token || current.context.role==="human")
            return json({ok:false,error:"节点尚未就绪或已变化，请刷新后核对。"},409);
          const draft=await creation.during("projects",()=>draftNode(localIdea?{...current.context,explore:true}:current.context,request.signal));
          const proof=trial_key&&pointer.trial&&draft.text?issueDraftProof(trial_key,pointer.trial.side,draft.text):undefined;
          return json({ok:true,data:{...draft,proof}});
        }
        if (url.pathname === "/api/first-draft") {
          const parsed = firstDraftRequestSchema.safeParse(await request.json().catch(() => null));
          if (!parsed.success) return json({ ok: false, error: "请填写项目名称与创作目标。" }, 400);
          const input = parsed.data;
          if(input.operation==="imagine") return json({ok:true,data:await creation.during("projects",()=>imagineProject(input,request.signal))});
          const { preferences } = (await app.call("getPreferences", {})).data as { preferences: { default_rewrite_skill: string | null } };
          const resourceGuidance=input.operation==="generate"?matchResourceStages(libraryDir,input.title+" "+input.goal,"script"):[];
          let semantic:SemanticSnapshot|undefined;
          if(input.operation==="context"&&input.project_id){
            const d=(await app.call("getProjectSemanticContext",{project_id:input.project_id})).data as {semantic:unknown};
            semantic=semanticForStage(semanticSnapshotSchema.safeParse(d.semantic).data,"script");
          }else if(input.operation==="generate"&&input.semantic_category_id){
            const catalog=semanticRegistrySchema.parse((await app.call("getSemanticCatalog",{})).data);
            const category=catalog.categories.find(c=>c.id===input.semantic_category_id&&c.enabled);
            if(!category)return json({ok:false,error:"指定类别不可用"},400);
            semantic=semanticForStage(semanticSnapshot(catalog,category.base_type,category.id),"script");
          }
          const preferred = !semantic?.writing_skills.length&&(input.operation === "context" || input.use_default) ? preferences.default_rewrite_skill : null;
          const slug=preferred||(!semantic?.writing_skills.length&&input.operation==="generate"&&input.use_default?resourceGuidance.find(g=>g.skill_slug)?.skill_slug:null);
          let skill: TextAssistSkill | undefined;
          if (slug) {
            const catalog = (await app.call("listCapabilities", {})).data as { capabilities: TextAssistCatalogEntry[] };
            const resolved = await resolveTextAssistSkills([slug], catalog.capabilities,
              resolve(process.env["CODEX_HOME"] || resolve(homedir(), ".codex"), "skills"), root);
            skill = resolved?.[0];
            if (!skill&&preferred) return json({ ok: false, error: "默认改写 Skill 已不可用。请换一个默认 Skill，或明确取消本次使用。" }, 400);
          }
          if (input.operation === "context") return json({ ok: true, data: { skill: skill ?? null,...(semantic&&{semantic}) } });
          return json({ ok: true, data: await creation.during("projects", () => generateFirstDraft(input, request.signal, skill, undefined,resourceGuidance,semantic)) });
        }
        if(url.pathname==="/api/semantic-preprocess"){
          server.timeout(request,60);
          const raw=await request.json().catch(()=>null);
          try{
            const data=await creation.during("projects",()=>semanticPreprocess(raw,request.signal));
            return json({ok:true,data});
          }catch(error){return json({ok:false,error:error instanceof Error?error.message.slice(0,900):"预处理未完成，项目未改动"},409);}
        }
        if (url.pathname === "/api/script-relation-graph") {
          const id=z.number().int().positive();
          const parsed=z.object({project_id:id,version_id:id}).strict().safeParse(await request.json().catch(()=>null));
          if(!parsed.success)return json({ok:false,error:"请选择已保存的文稿版本。"},400);
          const args=parsed.data;
          const [source,current]=await Promise.all([
            app.call("getProjectVersion",args),
            app.call("getScriptRelationGraph",{project_id:args.project_id}),
          ]);
          const manuscript=source.data as {script:string,version_no:number};
          const review=current.data as {script_version:number|null,design_revision:number,graph?:{script_version:number,edges:{scope?:unknown}[]}|null};
          if(manuscript.version_no!==review.script_version)
            return json({ok:false,error:"文稿已更新，请刷新后再生成。"},409);
          if(review.graph?.script_version===manuscript.version_no&&review.graph.edges.some(e=>e.scope))
            return json({ok:false,error:"已绑定镜头的图谱不能被整稿重新生成覆盖；请在原图上更新关系。"},409);
          if(!manuscript.script.trim()||manuscript.script.length>24000)
            return json({ok:false,error:"正文为空或超过两万四千字符，不能直接生成整稿图谱。"},400);
          const candidate=await creation.during("projects", () => generateScriptRelationGraph(manuscript.script,manuscript.version_no,request.signal));
          if(!candidate.graph)return json({ok:false,error:candidate.notice??"未生成图谱；原图谱没有改动。"},503);
          request.signal.throwIfAborted();
          await app.call("applyDesignSpace",{project_id:args.project_id,expected_revision:review.design_revision,actor:"ai",
            operation:{kind:"script_relation_graph",graph:candidate.graph}});
          return json({ok:true,data:(await app.call("getScriptRelationGraph",{project_id:args.project_id})).data});
        }
        if (url.pathname === "/api/text-assist") {
          const input = textAssistRequestSchema.safeParse(await request.json().catch(() => null));
          if (!input.success) return json({ ok: false, error: "选段为空、超过长度限制，或请求格式有误。" }, 400);
          const slugs = [...new Set([...(input.data.skill_slugs ?? []), ...(input.data.selection_skill_slugs ?? [])])];
          const catalog = slugs.length ? (await app.call("listCapabilities", {})).data as { capabilities: TextAssistCatalogEntry[] } : undefined;
          const skills = catalog ? await resolveTextAssistSkills(slugs, catalog.capabilities, resolve(process.env["CODEX_HOME"] || resolve(homedir(), ".codex"), "skills"), root) : [];
          if (!skills) return json({ ok: false, error: "所选 Skill 已移除、版本已变化或正文无法读取，请检查追加项。" }, 400);
          const scoped=input.data.project_id?app.reader.raw.query("SELECT goal,project_mode FROM projects WHERE id=?").get(input.data.project_id) as {goal:string,project_mode:string}|null:null;
          const guides=scoped?.project_mode==="production"?matchResourceStages(libraryDir,scoped.goal,"script",input.data.project_id):[];
          return json({ ok: true, data: await creation.during("projects", () => reviewText(input.data, request.signal, skills,undefined,guides)) });
        }
        if (url.pathname === "/api/creative-suggestions") {
          const input = creativeContextSchema.safeParse(await request.json().catch(() => null));
          if (!input.success) return json({ ok: false, error: "创作建议的上下文格式不正确。" }, 400);
          const target = { text: "projects", design: "design", review: "runs" } as const;
          return json({ ok: true, data: await creation.during(target[input.data.kind], () => suggestCreativeOptions(input.data, request.signal)) });
        }
        if (url.pathname === "/api/lesson-draft") {
          const input = lessonFeedbackSchema.safeParse(await request.json().catch(() => null));
          if (!input.success) return json({ ok: false, error: "请填写有效的反馈或案例描述。" }, 400);
          return json({ ok: true, data: await creation.during("lessons", () => generalizeLesson(input.data.feedback, request.signal)) });
        }
        if (url.pathname === "/actions" || url.pathname === "/api/actions") {
          const body = z.object({ action: z.string().min(1), args: z.unknown().optional() }).parse(await request.json());
          if (body.action === "saveDesignResource" && (!origin || !isSameOrigin(origin, url.origin))) {
            const entry = (body.args as {entry?:unknown} | undefined)?.entry;
            if (entry && typeof entry === "object" && Object.hasOwn(entry,"user_stacks"))
              return json({ok:false,error:"用户指定的技术栈仅可从本机设计资源编辑面板修改"},403);
          }
          const result = await managedAction(body.action, body.args ?? {});
          if (result.invalidated) creation.written(body.action, body.args, external);
          return json({ ok: true, ...result });
        }
        if (url.pathname === "/api/backup") return json({ ok: true, ...app.backup() });
        return json({ ok: false, error: "接口不存在" }, 404);
      }
      if (request.method !== "GET" && request.method !== "HEAD") return json({ ok: false, error: "请求方法不支持" }, 405);
      if (url.pathname === "/api/health") {
        return json({ appId: "director-desk-local", status: "ready", pid: process.pid, port, database: app.databasePath, migrations: (app.raw.query("SELECT count(*) AS count FROM __local_migrations").get() as {count: number}).count,
          api: { status: "ready" }, ui: await clientReadiness(clientDist),
          integrations: { designSystems: "local-files", guides: "local-files", localDelivery: "ready" } });
      }
      if (url.pathname === "/api/actions") {
        return json({ appId: "director-desk-local", ...readActionCatalog(app.actions, actionGroups, url.searchParams) });
      }
      if (url.pathname === "/api/debug-joint-loop") {
        const runId=jointLoopRunId.parse(Number(url.searchParams.get("run")));
        const id=url.searchParams.get("id"), image=url.searchParams.get("image");
        if(image&&id) {
          const bytes=await jointLoop.image(runId,id,image);
          return bytes ? new Response(new Uint8Array(bytes),{headers:{...securityHeaders,"Content-Type":"image/png","Cache-Control":"no-store"}})
            : json({ok:false,error:"指定的调试证据不存在"},404);
        }
        if(url.searchParams.has("history"))return json({ok:true,data:await jointLoop.history(runId)});
        return json({ok:true,data:id?await jointLoop.report(runId,id):await jointLoop.latest(runId)});
      }
      if (url.pathname === "/api/resource-sync") {
        const ids = z.array(z.string().min(1).max(160)).min(1).max(20).parse(url.searchParams.getAll("id"));
        return json(await resourceSyncStatus(libraryDir, ids, { dataDir: dataDirectory, packs: packManager }));
      }
      if (url.pathname === "/api/review-mailbox") {
        return json({ ok: true, data: readReviewMailbox(app.reader.db) });
      }
      if (url.pathname === "/api/review-origin") {
        const origin = revisionOriginRequest.parse(Object.fromEntries(url.searchParams));
        return json({ ok: true, data: await readRevisionOrigin(origin, app.call) });
      }
      if (url.pathname === "/api/review-audio") {
        const runId=Number(url.searchParams.get("run"));
        const batchId=url.searchParams.get("batch") ?? "";
        const ref=url.searchParams.get("ref") ?? "";
        if (!Number.isSafeInteger(runId)||runId<=0||ref.length>1024||batchId.length>100)
          return json({ok:false,error:"审片视频定位无效"},400);
        const row=app.reader.raw.query("SELECT batches_json, outputs_json FROM runs WHERE id = ?").get(runId) as
          {batches_json:string;outputs_json:string}|null;
        const outputs=row && (batchId==="final" ? parseRunOutputs(row.outputs_json)
          : parseRunBatches(row.batches_json).find(batch=>batch.id===batchId)?.outputs);
        if (!outputs?.some(output=>output.ref===ref)) return json({ok:false,error:"未找到该批次视频"},404);
        return json({ok:true,data:await reviewVideoAudioInfo(ref)});
      }
      if (url.pathname === "/events") {
        let controller: ReadableStreamDefaultController<Uint8Array>;
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            controller = c; eventClients.add(c); c.enqueue(encoder.encode(": connected\n\n"));
            if (creation.snapshot().length) c.enqueue(creationEvent(creation.snapshot()));
          },
          cancel() { eventClients.delete(controller); },
        });
        return new Response(stream, { headers: { ...securityHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "Connection": "keep-alive" } });
      }
      if (url.pathname.startsWith("/collection-media/")) {
        const file=url.pathname.slice("/collection-media/".length);
        if (!collectionMediaKey.test(file)) return json({ok:false,error:"收藏文件不存在"},404);
        return serveFile(resolve(dirname(app.databasePath),"collection-media"),file,request);
      }
      if (url.pathname.startsWith("/music-media/")) {
        const key=url.pathname.slice("/music-media/".length);
        if (!musicKeyPattern.test(key)) return json({ok:false,error:"音乐文件不存在"},404);
        return serveFile(musicDirectory(dirname(app.databasePath)),`${key}.m4a`,request);
      }
      // The public-sign live resource contains small compatibility re-exports.
      // Publish only these two public, dependency-free canonical modules, not
      // the shared tree or arbitrary local files. Offline ZIPs contain bytes.
      if ((request.method==="GET"||request.method==="HEAD") &&
          (url.pathname==="/shared/skeletal-motion/public-sign-carry.mjs"||
           url.pathname==="/shared/skeletal-motion/limb-ik.mjs")) {
        if(request.headers.get("sec-fetch-site")==="cross-site")
          return json({ok:false,error:"资源仅供本机 Forma 使用"},403);
        return serveFile(resolve(root,"shared/skeletal-motion"),
          url.pathname.endsWith("/limb-ik.mjs")?"limb-ik.mjs":"public-sign-carry.mjs",request);
      }
      if (url.pathname.startsWith("/packs/") && (request.method === "GET" || request.method === "HEAD")) {
        const packed = packManager.servePath(url.pathname);
        if (!packed) return json({ ok: false, error: "资源包文件不存在" }, 404);
        return serveFile(packManager.root, packed.slice(packManager.root.length + 1), request, url.pathname);
      }
      if (url.pathname === "/guides/design-assets/catalog.json" && (request.method === "GET" || request.method === "HEAD")) {
        const merged = readMergedDesignCatalog(libraryDir, dirname(app.databasePath));
        const body = JSON.stringify(merged.data);
        return new Response(request.method === "HEAD" ? null : body, {
          headers: { ...securityHeaders, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        });
      }
      const mounts: [string, string][] = [
        ["/design-systems/", resolve(libraryDir, "design-systems")],
        ["/guides/", resolve(libraryDir, "guides")],
        ["/viz3d-run/", "library/试跑证据"],
        ["/architecture/", "handover/architecture"],
        ["/handover/", "handover"],
        ["/research/", "library/研读笔记"],
        ["/deliverables/", process.env["DIRECTOR_DELIVERABLES_DIR"] || "deliverables"],
      ];
      for (const [prefix, folder] of mounts) {
        if (url.pathname.startsWith(prefix)) return serveFile(resolve(root, folder), decodeURIComponent(url.pathname.slice(prefix.length)), request, url.pathname);
      }
      if (url.pathname === "/icon.webp") return serveFile(root, "icon.webp", request);
      if (url.pathname.startsWith("/assets/")) return serveFile(clientDist, decodeURIComponent(url.pathname.slice(1)), request);
      if (url.pathname === "/story-still.html" && (request.method === "GET" || request.method === "HEAD"))
        return serveFile(clientDist, "story-still.html", request);
      if (url.pathname === "/" || url.pathname === "/index.html") {
        const ui = await clientReadiness(clientDist);
        if (ui.status !== "ready") return clientUnavailable(ui, request, securityHeaders);
        const html = readFileSync(resolve(clientDist, "index.html"), "utf8");
        return new Response(request.method === "HEAD" ? null : html, {
          headers: {
            ...securityHeaders,
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Set-Cookie": controlCookie(controlToken),
          },
        });
      }
      return json({ ok: false, error: "页面不存在" }, 404);
    } catch (error) {
      const classified = classifyHttpError(error);
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${new Date().toISOString()} ${request.method} ${url.pathname}: ${message}`);
      return json(classified.body, classified.status);
    }
  },
});

const statePath = resolve(app.databasePath, "../server.json");
writeFileSync(statePath, JSON.stringify({ appId: "director-desk-local", pid: process.pid, port, started_at: new Date().toISOString() }, null, 2));
console.log(`Forma 本地版已启动：http://127.0.0.1:${server.port}`);
console.log(`数据库：${app.databasePath}`);

async function shutdown() {
  server.stop(true);
  clearInterval(keepAlive);
  for (const client of eventClients) { try { client.close(); } catch { /* disconnected */ } }
  await storyStageExports.close();
  await jointLoop.close();
  await maintenance.idle();
  app.raw.close();
  if (existsSync(statePath)) {
    try { if (JSON.parse(readFileSync(statePath, "utf8")).pid === process.pid) unlinkSync(statePath); } catch { /* stale state */ }
  }
  if (existsSync(controlTokenFile)) {
    try { if (readFileSync(controlTokenFile, "utf8").trim() === controlToken) unlinkSync(controlTokenFile); } catch { /* stale token */ }
  }
  const portTokenFile = portTokenPath(port, dirname(app.databasePath));
  if (existsSync(portTokenFile)) {
    try { if (readFileSync(portTokenFile, "utf8").trim() === controlToken) unlinkSync(portTokenFile); } catch { /* stale token */ }
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
