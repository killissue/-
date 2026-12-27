import { storyStageSchema, type StoryStage } from "../../../shared/story-stage";
import { createStoryViewport,type StoryDiagnosticPass } from "./story-viewport-engine";

declare global {
  interface Window {
    formaCaptureStoryShot: (stage: StoryStage, seconds: number,pass?:StoryDiagnosticPass) => Promise<string | null>;
    formaStoryCaptureError?:string;
    formaStoryCaptureWarnings?:string[];
    formaOpenStoryCapture: (stage: StoryStage) => Promise<boolean>;
    formaCaptureStoryFrame: (seconds: number, mode?:"raster"|"pathtrace") => Promise<string|null>;
    formaCloseStoryCapture: () => void;
  }
}

// Only paints caller-supplied, validated data. The isolated page cannot open
// projects or run actions: it has no database connection. The CLI permits only the pinned model paths.
window.formaCaptureStoryShot = async (input, seconds, pass="beauty") => {
  window.formaStoryCaptureError=undefined;
  const host = document.getElementById("story-still");
  const parsed = storyStageSchema.safeParse(input);
  if (!["beauty","clay","wire"].includes(pass)||!host || !parsed.success || !Number.isFinite(seconds) || seconds<0 || seconds>parsed.data.duration) return null;
  let viewport: ReturnType<typeof createStoryViewport> | undefined;
  try {
    viewport = createStoryViewport(host,()=>{},()=>{},()=>{});
    viewport.update(parsed.data,seconds,"shot",null,"translate",false);
    await viewport.waitForModels();
    return viewport.captureShot(pass);
  } catch (error) {
    window.formaStoryCaptureError=error instanceof Error?error.message:"模型加载失败";return null;
  } finally {
    viewport?.dispose();
  }
};

// For film export: one isolated frozen scene, one renderer and one model pool.
// Seeking never advances a wall-clock simulation. Each sample uses authored seconds.
let film: {stage:StoryStage;viewport:ReturnType<typeof createStoryViewport>}|null=null;
let generation=0;
window.formaCloseStoryCapture=()=>{
  generation++;
  film?.viewport.dispose();film=null;
};
window.formaOpenStoryCapture=async input=>{
  window.formaCloseStoryCapture();
  const mine=generation;
  const host=document.getElementById("story-still");
  const parsed=storyStageSchema.safeParse(input);
  window.formaStoryCaptureError=undefined;
  if(!host||!parsed.success){window.formaStoryCaptureError="无效影棚场景";return false;}
  let viewport:ReturnType<typeof createStoryViewport>|undefined;
  try{
    viewport=createStoryViewport(host,()=>{},()=>{},()=>{});
    viewport.update(parsed.data,0,"shot",null,"translate",false);
    await viewport.waitForModels();
    if(mine!==generation){viewport.dispose();return false;}
    film={stage:parsed.data,viewport};return true;
  }catch(error){
    viewport?.dispose();window.formaStoryCaptureError=error instanceof Error?error.message:"影棚无法初始化";return false;
  }
};
window.formaCaptureStoryFrame=async (seconds,mode="raster")=>{
  window.formaStoryCaptureError=undefined;window.formaStoryCaptureWarnings=undefined;
  const active=film;
  if(!active||!["raster","pathtrace"].includes(mode)||!Number.isFinite(seconds)||seconds<0||seconds>=active.stage.duration){window.formaStoryCaptureError="帧超出已冻结场景时长";return null;}
  try{
    active.viewport.update(active.stage,seconds,"shot",null,"translate",false);
    await active.viewport.waitForModels();
    if(active!==film)throw Error("影棚已关闭");
    if(mode==="pathtrace"){
      const traced=await active.viewport.capturePathTrace("film",true);
      window.formaStoryCaptureWarnings=traced.report.warnings;
      return traced.png;
    }
    const png=active.viewport.captureShot("beauty");
    if(!png)throw Error("无法捕捉场景帧");
    return png;
  }catch(error){window.formaStoryCaptureError=error instanceof Error?error.message:"捕捉失败";return null;}
};
