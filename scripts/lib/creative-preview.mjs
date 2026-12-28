import { lstat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { renderBrowser } from "./media-tools.mjs";
import {storyExportSize,storyExportMaxFrames,storyExportPngLimit} from "../../shared/story-export-profile.mjs";

const fileNames = { manuscript:"manuscript-preview.png", storyboard:"storyboard-preview.png", canvas:"canvas-preview.png", studio:"studio-preview.png", review:"review-preview.png" };
const localHosts = new Set(["localhost","127.0.0.1","[::1]"]);
const safeReadActions = new Set([
  "listProjects","getProject","getProjectVersion","getProjectTextReview","getScriptRelationGraph","getPreferences",
  "listCapabilities","getCapabilityUsage","getLibraryFavorites","listDesignSystems","listFilmTypes","getProjectDesignStack",
  "listScenes","listGuides","listSceneResourcePlans","listSceneTransitions",
  "recommendGuides","getDesignSpace","getStoryStage",
]);
const previewImage = /^data:image\/(?:svg\+xml|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;
const idToken = (value,limit=80) => typeof value === "string" && value.length <= limit && /^[A-Za-z0-9_-]+$/.test(value);
const relativeMedia = value => typeof value === "string" && value.startsWith("deliverables/") && value.length <= 1024 &&
  !/[\\:\u0000-\u001f\u007f]/.test(value) && value.split("/").every(part => part.trim() && part !== "." && part !== "..") && /\.mp4$/i.test(value);

class PreviewIssue extends Error {
  constructor(code,message) { super(message); this.code=code; }
}
const stop = (code,message) => { throw new PreviewIssue(code,message); };
const atDefaults = (time,frame) => frame !== undefined ? { frame } : time !== undefined ? { seconds:time } : { frame:0 };
function localBase(base) {
  let url;
  try { url = new URL(base); } catch { stop("preview_origin_invalid","预览只支持本机 Forma 地址。"); }
  if (url.protocol !== "http:" || !localHosts.has(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    stop("preview_origin_invalid","预览只支持本机 Forma 地址。");
  return url;
}
async function post(url,path,payload) {
  const response=await fetch(new URL(path,url),{method:"POST",redirect:"error",headers:await (await import("./control-auth.mjs")).controlAuthHeaders(url,{"Content-Type":"application/json"}),
    signal:AbortSignal.timeout(25_000),body:JSON.stringify(payload)});
  const result=await response.json();
  if(!response.ok || result?.ok!==true) {
    const reason=typeof result?.error==="string"?result.error:"";
    if(/草图版本|有效片段|可预览范围|冻结帧时钟|原始帧时间|帧率或帧数|唯一定位|已登记的本机 MP4|速率|文件已变化/.test(reason) &&
       reason.length<=120 && !/[/\\]/.test(reason)) stop("frame_unavailable",reason);
    stop("preview_request_failed","Forma 未能读取这个已保存的预览目标。");
  }
  return result.data;
}
const action=(url,name,args)=>post(url,"/actions",{action:name,args});
const queryPage=(base,module,projectId,extra={})=>{
  const url=new URL("/",base);
  url.search=new URLSearchParams({module,project:String(projectId),...extra}).toString();
  return url.href;
};
async function guardedContext(browser,base,allowApp,studioOnly=false,modelPaths=new Set()) {
  const context=await browser.newContext({viewport:{width:1400,height:1000},deviceScaleFactor:1,reducedMotion:"reduce",acceptDownloads:false,serviceWorkers:"block"});
  if (typeof context.routeWebSocket==="function") await context.routeWebSocket("**/*",socket=>socket.close());
  await context.route("**/*",async route=>{
    try {
      const req=route.request(), url=new URL(req.url()), method=req.method();
      // Embedded GLB textures are decoded from browser-local object URLs.
      // These do not reach the network; never route.fetch a blob/data URL.
      if(studioOnly && method==="GET" && (url.protocol==="data:" || (url.protocol==="blob:" && url.origin===base.origin)))
        return await route.continue();
      if (!allowApp || url.origin!==base.origin) return await route.abort();
      if (studioOnly && (method!=="GET" || !(url.pathname==="/story-still.html" || url.pathname.startsWith("/assets/") || (!url.search && modelPaths.has(url.pathname)))))
        return await route.abort();
      let postData;
      if (url.pathname==="/actions") {
        if(method!=="POST") return await route.abort();
        const packet=req.postDataJSON();
        if(!safeReadActions.has(packet?.action)) return await route.abort();
        if(packet.action==="listScenes") postData={...packet,args:{...packet.args,read_only:true}};
      } else if(!["GET","HEAD"].includes(method) || url.pathname.startsWith("/actions/")) return await route.abort();
      // Don't follow even a same-host redirect: a misconfigured asset or app
      // route must not cause a request to an external host.
      const response=await route.fetch({maxRedirects:0,timeout:18_000,...(postData?{postData}:{})});
      if(response.status()>=300 && response.status()<400) return await route.abort();
      return await route.fulfill({response});
    } catch { await route.abort().catch(()=>{}); }
  });
  return context;
}

async function cropVisible(page,element) {
  await element.waitFor({timeout:10_000});
  await element.evaluate(el=>el.scrollIntoView({block:"start",inline:"nearest"}));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const box=await element.boundingBox();
  const vp=page.viewportSize();
  if(!box || !vp) stop("preview_surface_missing","没有可截图的实际页面预览。");
  const left=Math.max(0,Math.floor(box.x)), top=Math.max(0,Math.floor(box.y));
  const right=Math.min(vp.width,Math.floor(box.x+box.width)), bottom=Math.min(vp.height,Math.floor(box.y+box.height));
  if(right-left<10 || bottom-top<10) stop("preview_surface_missing","没有可截图的实际页面预览。");
  return page.screenshot({type:"png",animations:"disabled",timeout:16_000,clip:{x:left,y:top,width:right-left,height:bottom-top}});
}
async function paintData(page,image) {
  if (typeof image!=="string" || image.length>5_000_000 || !previewImage.test(image))
    stop("preview_image_invalid","Forma 没有返回可用的单帧图像。");
  await page.setContent(`<!doctype html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>html,body{margin:0;background:#182028}img{display:block;width:min(1400px,100vw);height:min(1000px,100vh);object-fit:contain}</style></head><body><img src="${image}"></body></html>`);
  const img=page.locator("img");
  await img.evaluate(el=>el.decode());
  await img.evaluate(el=>{
    const ratio=el.naturalWidth/el.naturalHeight;
    const w=Math.min(1400,1000*ratio);
    el.style.width=w+"px";
    el.style.height=w/ratio+"px";
  });
  return img.screenshot({type:"png",timeout:16_000});
}
async function previewFrames(base,target,projectId,locator,time,frame) {
  let source;
  if(target==="canvas"){
    const revision=locator.sketch_revision??locator.revision;
    if(!idToken(locator.sketch_id) || !positive(revision)) stop("preview_sketch_required","请先指定已保存的画布草图 ID 和版本。");
    source={kind:"sketch",project_id:projectId,sketch_id:locator.sketch_id,revision};
  } else {
    if(!positive(locator.run_id) || !idToken(locator.batch_id,100) || !relativeMedia(locator.output_ref))
      stop("preview_review_target_required","请先指定同项目、已登记的执行单、批次和本机 MP4。");
    const chosenFrame=frame??(time===undefined?locator.frame:undefined);
    if(chosenFrame===undefined && time===undefined) stop("preview_review_frame_required","请指定要查看的成片帧或秒数。");
    if(chosenFrame!==undefined && (!Number.isSafeInteger(chosenFrame)||chosenFrame<0||chosenFrame>10_000_000)) stop("preview_position_invalid","帧位不在可预览范围内。");
    frame=chosenFrame;
    const runData=await action(base,"listRuns",{run_id:locator.run_id});
    if(!runData?.runs?.some(run=>run.id===locator.run_id && run.project_id===projectId))
      stop("preview_review_project_mismatch","该执行单不属于当前项目。");
    source={kind:"video",run_id:locator.run_id,batch_id:locator.batch_id,ref:locator.output_ref};
  }
  const data=await post(base,"/api/frame-preview",{source,at:atDefaults(time,frame),radius:0});
  const still=data?.stills?.[0];
  if(data?.source!==source.kind || data.stills?.length!==1 || data.center!==still?.frame || !Number.isFinite(still?.seconds) ||
      (frame!==undefined&&still.frame!==frame) || typeof data.version!=="string" || data.version.length>200)
    stop("preview_image_invalid","Forma 没有返回匹配的指定帧。");
  return {image:still.image,metadata:{frame:still.frame,seconds:still.seconds,version:data.version}};
}
async function manuscriptPage(base, projectId, locator, page) {
  if(!positive(locator.version_no)) stop("preview_manuscript_required","请先保存文稿，再预览指定的当前版本。");
  if(locator.version_id!==undefined) {
    if(!positive(locator.version_id)) stop("preview_manuscript_required","请指定有效的已保存文稿版本。");
    const requested=await action(base,"getProjectVersion",{project_id:projectId,version_id:locator.version_id});
    if(requested?.id!==locator.version_id||requested?.version_no!==locator.version_no)
      stop("preview_manuscript_version_changed","文稿版本编号与保存记录不一致，请重新读取文稿。");
  }
  await page.goto(queryPage(base,"projects",projectId),{waitUntil:"domcontentloaded"});
  const paper=page.locator(".manuscript-stack [data-sheet=read][data-front=true]");
  await paper.getByText(`已保存 · V${locator.version_no}`,{exact:true}).waitFor({timeout:10_000}).catch(()=>{
    stop("preview_manuscript_version_changed","页面当前保存版本不等于请求版本，请重新读取文稿。");
  });
  await paper.getByRole("article",{name:"读稿正文"}).locator("[data-text-start]").first().waitFor({timeout:10_000}).catch(()=>{
    stop("preview_manuscript_empty","该版本暂无可预览的文稿正文。");
  });
  return {bytes:await cropVisible(page,paper),metadata:{version_no:locator.version_no,...(positive(locator.version_id)?{version_id:locator.version_id}:{})}};
}
async function storyboardPage(base,projectId,locator,page) {
  const scene=locator.scene_id;
  const whole=typeof locator.storyboard_hash==="string"&&/^[a-f0-9]{64}$/.test(locator.storyboard_hash);
  if(!positive(scene)&&!whole) stop("preview_scene_required","请指定已经确认属于当前项目的分镜编号。");
  await page.goto(queryPage(base,"plan",projectId),{waitUntil:"domcontentloaded"});
  if(!positive(scene)&&whole){
    const grid=page.locator(".scene-card-grid").filter({has:page.locator(".plan-scene-card")});
    await grid.waitFor({timeout:10_000}).catch(()=>stop("preview_scene_missing","当前项目没有可截图的分镜。"));
    const bytes=await cropVisible(page,grid);
    const visible_scene_ids=await grid.locator(".plan-scene-card").evaluateAll(cards=>cards.flatMap(card=>{
      const r=card.getBoundingClientRect(), id=Number(card.getAttribute("data-guide-scene"));
      return Number.isSafeInteger(id)&&id>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth?[id]:[];
    }));
    return {bytes,metadata:{storyboard_hash:locator.storyboard_hash,visible_scene_ids}};
  }
  const card=page.locator(`.plan-scene-card[data-guide-scene="${scene}"]`);
  await card.waitFor({timeout:10_000}).catch(()=>stop("preview_scene_missing","当前项目里没有找到该分镜。"));
  // Native details state is local display only, no user interaction or saving.
  await card.evaluate(el=>{el.open=true;});
  return {bytes:await cropVisible(page,card),metadata:{scene_id:scene}};
}
async function studioInput(base,projectId,locator,time,frame) {
  const revision=locator.stage_revision??locator.revision;
  if(!positive(revision)) stop("preview_studio_required","请先保存剧情影棚，再预览对应版本。");
  if(frame!==undefined && !(Number.isFinite(locator.fps)&&locator.fps>0))
    stop("preview_position_invalid","剧情影棚使用秒数定位；传帧位时须有已知帧率。");
  const seconds=time??(frame===undefined?0:frame/locator.fps);
  if(seconds>120||Math.abs(seconds*100-Math.round(seconds*100))>1e-7)
    stop("preview_position_invalid","剧情影棚预览使用 0.01 秒步进；请指定画面秒数。");
  const {revision:current,stage}=await action(base,"getStoryStage",{project_id:projectId});
  if(current!==revision) stop("preview_studio_version_changed","影棚当前版本不等于请求版本，请重新读取场景。");
  if(!stage || !Number.isFinite(stage.duration) || seconds>stage.duration)
    stop("preview_position_invalid","指定秒数超出影棚时长。");
  const modelPaths=new Set((stage.objects??[]).flatMap(o=>o.kind==="model"&&typeof o.model?.ref==="string"&&/^\/guides\/design-assets\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*\.glb$/i.test(o.model.ref)?[o.model.ref]:[]));
  return {stage,seconds,revision,modelPaths};
}
async function studioPage(base,{stage,seconds,revision},page,pass) {
  const response=await page.goto(new URL("/story-still.html",base).href,{waitUntil:"load"});
  if(!response?.ok() || !(await page.evaluate(()=>typeof window.formaCaptureStoryShot==="function")))
    stop("preview_studio_build_required","缺少影棚取图页面，请重新构建 Forma 界面。");
  const png=await page.evaluate(async ({stage,seconds,pass})=>{
    let timer;
    try { return await Promise.race([
      window.formaCaptureStoryShot(stage,seconds,pass),
      new Promise(resolve=>{timer=setTimeout(()=>{window.formaStoryCaptureError="影棚模型载入超时";resolve(null);},25_000);}),
    ]); } finally { clearTimeout(timer); }
  },{stage,seconds,pass});
  if(!png&&(stage.objects??[]).some(o=>o.kind==="model")) {
    const issue=await page.evaluate(()=>window.formaStoryCaptureError);
    if(issue)stop("preview_model_unavailable","影棚模型原件无效或无法载入，未生成缺失模型的镜头。");
  }
  if(typeof png!=="string" || png.length>8_000_000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(png))
    stop("preview_webgl_unavailable","本机 Chromium 无法绘制剧情影棚 WebGL。");
  const bytes=Buffer.from(png.slice("data:image/png;base64,".length),"base64");
  if(bytes.length<33 || bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a" ||
      bytes.readUInt32BE(16)!==960 || bytes.readUInt32BE(20)!==540)
    stop("preview_image_invalid","影棚未返回有效的 960 × 540 画面。");
  const {stageAnchors}=await import("../../shared/rendered-memory.ts");
  const anchors=stageAnchors(stage,seconds,960/540);
  return {bytes,metadata:{stage_revision:revision,seconds,anchors,...(pass&&{diagnostic_pass:pass})}};
}

/** Paint the exact saved artifact; no writes to project state or publishing. */
const svgPrefix="data:image/svg+xml;base64,";
// The existing server already generates the exact sketch SVG. A browserless
// fallback preserves that original vector frame, not a simulated screenshot.
async function saveCanvasVector(image,outputDir){
  const ref=image?.image;
  if(typeof ref!=="string"||ref.length>5_000_000||!ref.startsWith(svgPrefix)||!previewImage.test(ref))
    stop("preview_image_invalid","Forma 没有返回可用的单帧 SVG。");
  const bytes=Buffer.from(ref.slice(svgPrefix.length),"base64"),xml=bytes.toString("utf8");
  // Standalone files have a different trust surface than <img>. Only accept
  // the static markup produced by the local SketchPicture renderer.
  if(!/^<svg(?:\s|>)/.test(xml)||!/<\/svg>\s*$/.test(xml)||/<(?:script|foreignObject|iframe|object|embed)\b|<!DOCTYPE|\son[a-z]+\s*=|javascript:/i.test(xml))
    stop("preview_image_invalid","SVG 含非静态内容，不生成独立预览文件。");
  for(const m of xml.matchAll(/\s(?:xlink:)?href="([^"]*)"/gi))if(!/^#[^"\s]+$/.test(m[1])&&!/^data:image\/svg\+xml;base64,[A-Za-z0-9+/]+={0,2}$/.test(m[1]))
    stop("preview_image_invalid","SVG 含外部引用，不生成独立预览文件。");
  const file="canvas-preview.svg";
  try{await writeFile(join(outputDir,file),bytes,{flag:"wx",mode:0o600});}
  catch{stop("preview_output_unavailable","无法写入新的本地 SVG 预览；不会覆盖已有文件。");}
  return {ready:true,target:"canvas",preview:file,format:"svg",rasterized:false,note:"无可用 Chromium，保存原帧 SVG；未进行 PNG 栅格化，文字显示取决于本机字体。",...image.metadata};
}
export async function previewCreativeArtifact({base,projectId,target,locator={},time,frame,pass},outputDir) {
  let browser,canvasSource;
  try {
    const url=localBase(base);
    if(pass!==undefined&&(target!=="studio"||!["beauty","clay","wire"].includes(pass)))stop("preview_pass_invalid","诊断材质仅适用于影棚 beauty/clay/wire。");
    if(target==="design") target="canvas";
    if(!Object.hasOwn(fileNames,target)||!positive(projectId)||!locator||typeof locator!=="object"||Array.isArray(locator))
      stop("preview_target_invalid","请指定有效项目及可预览的 Forma 创作对象。");
    if((time!==undefined && (!Number.isFinite(time)||time<0||time>86_400)) ||
       (frame!==undefined && (!Number.isSafeInteger(frame)||frame<0||frame>10_000_000)) ||
       (frame!==undefined&&time!==undefined) ||
       ((target==="manuscript"||target==="storyboard")&&(frame!==undefined||time!==undefined)))
      stop("preview_position_invalid","请指定一个有效的帧位或秒数。");
    const output=await lstat(outputDir).catch(()=>null);
    if(!output?.isDirectory()||output.isSymbolicLink()) stop("preview_workspace_invalid","预览只写入已创建的独立工作目录。");
    const image=target==="canvas"||target==="review" ? await previewFrames(url,target,projectId,locator,time,frame) : null;
    if(target==="canvas")canvasSource=image;
    const studio=target==="studio" ? await studioInput(url,projectId,locator,time,frame) : null;
    const {chromium}=await import("playwright").catch(()=>stop("preview_browser_unavailable","此环境缺少用于预览的 Playwright。"));
    let executablePath;
    try { executablePath=renderBrowser([chromium.executablePath()]); } catch {
      stop("preview_browser_unavailable","找不到本机 Chromium；可配置 DIRECTOR_DEBUG_BROWSER。");
    }
    browser=await chromium.launch({executablePath,headless:true,timeout:15_000,args:[
      "--disable-background-networking","--disable-component-update","--disable-sync",
      ...(target==="studio"?["--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader"]:[]),
    ]}).catch(()=>stop("preview_browser_unavailable","无法启动本机 Chromium 进行预览。"));
    const context=await guardedContext(browser,url,!image,target==="studio",studio?.modelPaths??new Set());
    const page=await context.newPage();
    page.setDefaultTimeout(10_000);
    const result=image?{bytes:await paintData(page,image.image),metadata:image.metadata}:target==="studio"?
      await studioPage(url,studio,page,pass):target==="manuscript"?
      await manuscriptPage(url,projectId,locator,page):await storyboardPage(url,projectId,locator,page);
    const file=fileNames[target];
    try { await writeFile(join(outputDir,file),result.bytes,{flag:"wx",mode:0o600}); } catch {
      stop("preview_output_unavailable","无法写入新的本地预览图；不会覆盖已有文件。");
    }
    return {ready:true,target,preview:file,...result.metadata};
  } catch (error) {
    if(target==="canvas"&&canvasSource&&error instanceof PreviewIssue&&error.code==="preview_browser_unavailable"){
      try{return await saveCanvasVector(canvasSource,outputDir);}
      catch(fallbackError){error=fallbackError;}
    }
    return {ready:false,target,issues:[error instanceof PreviewIssue ? {code:error.code,message:error.message} :
      {code:"preview_unavailable",message:"Forma 未能生成预览，请确认本地服务和指定创作内容可用。"}]};
  } finally { await browser?.close().catch(()=>{}); }
}

// Native stage recording uses the same isolated page and pinned model allowlist
// as a single-frame preview, but holds one scene for the entire frozen revision.
// The caller consumes one PNG at a time: no wall clock, screenshots, or camera
// edits are involved, and no action endpoint is accessible to the render page.
/**
 * @param {{base:string,stage:import("../../shared/story-stage").StoryStage,fps:number,frames:number,signal:AbortSignal,render_mode?:"raster"|"pathtrace",resolution?:"540p"|"720p"|"1080p"}} input
 * @param {(bytes:Buffer,index:number,warnings?:string[])=>Promise<void>} consume
 */
export async function captureStoryStageFrames({base,stage,fps,frames,signal,render_mode="raster",resolution},consume) {
  const url=localBase(base);
  if(![12,24,30].includes(fps)||!positive(frames)||frames>3600||
     !(stage.duration>=.5&&stage.duration<=120)||((frames-1)/fps)>=stage.duration||frames/fps<stage.duration)
    throw new Error("影棚导出时间轴无效");
  if(!["raster","pathtrace"].includes(render_mode)||(render_mode==="pathtrace"&&(fps!==12||stage.duration>2)))throw Error("路径追踪试片规格无效");
  const {width:expectedWidth,height:expectedHeight}=storyExportSize(render_mode,resolution);
  if(frames>storyExportMaxFrames(expectedWidth,expectedHeight))throw Error("影棚导出超过渲染预算");
  const modelPaths=new Set(stage.objects.flatMap(o=>o.kind==="model"&&typeof o.model?.ref==="string"&&/^\/guides\/design-assets\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*\.glb$/i.test(o.model.ref)?[o.model.ref]:[]));
  signal.throwIfAborted();
  const {chromium}=await import("playwright");
  const executablePath=renderBrowser([chromium.executablePath()]);
  const browser=await chromium.launch({executablePath,headless:true,timeout:15_000,args:[
    "--disable-background-networking","--disable-component-update","--disable-sync",
    "--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader",
  ]});
  const stopBrowser=()=>{void browser.close().catch(()=>{});};
  signal.addEventListener("abort",stopBrowser,{once:true});
  try {
    signal.throwIfAborted();
    const context=await guardedContext(browser,url,true,true,modelPaths);
    const page=await context.newPage();
    page.setDefaultTimeout(10_000);
    const response=await page.goto(new URL("/story-still.html",url).href,{waitUntil:"load",timeout:25_000});
    if(!response?.ok()||!(await page.evaluate(()=>typeof window.formaOpenStoryCapture==="function"&&
      typeof window.formaCaptureStoryFrame==="function"&&typeof window.formaCloseStoryCapture==="function")))
      throw Error("影棚导出页面缺失，请重新构建 Forma 界面。");
    const opened=await page.evaluate(async ({input,width,height})=>{
      let timer;
      try{return await Promise.race([window.formaOpenStoryCapture(input,{width,height}),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),25_000);})]);}
      finally{clearTimeout(timer);}
    },{input:stage,width:render_mode==="raster"?expectedWidth:960,height:render_mode==="raster"?expectedHeight:540});
    if(opened!==true){
      const reason=await page.evaluate(()=>window.formaStoryCaptureError);
      throw Error("影棚场景或模型无法载入"+(typeof reason==="string"?": "+reason.slice(0,160):""));
    }
    for(let i=0;i<frames;i++){
      signal.throwIfAborted();
      const captured=await page.evaluate(async ({seconds,mode})=>{
        let timer;
        try{
          const png=await Promise.race([window.formaCaptureStoryFrame(seconds,mode),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),mode==="pathtrace"?120_000:25_000);})]);
          return {png,warnings:window.formaStoryCaptureWarnings??[]};
        }finally{clearTimeout(timer);}
      },{seconds:i/fps,mode:render_mode});
      const png=captured.png;
      if(typeof png!=="string"||png.length>Math.ceil(storyExportPngLimit/3)*4+22||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(png))
        throw Error("影棚第 "+(i+1)+" 帧无法绘制 WebGL 画面");
      const bytes=Buffer.from(png.slice("data:image/png;base64,".length),"base64");
      if(bytes.length<33||bytes.length>storyExportPngLimit||bytes.subarray(0,8).toString("hex")!=="89504e470d0a1a0a"||
         bytes.readUInt32BE(16)!==expectedWidth||bytes.readUInt32BE(20)!==expectedHeight)
        throw Error("影棚第 "+(i+1)+" 帧的 PNG 尺寸与导出模式不符");
      const warnings=Array.isArray(captured.warnings)?captured.warnings.filter(x=>typeof x==="string").map(x=>x.slice(0,150)).slice(0,30):[];
      await consume(bytes,i,warnings);
    }
    await page.evaluate(()=>window.formaCloseStoryCapture());
  } finally {
    signal.removeEventListener("abort",stopBrowser);
    await browser.close().catch(()=>{});
  }
}
