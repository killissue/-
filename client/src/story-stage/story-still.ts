import { storyStageSchema, type StoryStage } from "../../../shared/story-stage";
import { createStoryViewport,type StoryDiagnosticPass } from "./story-viewport-engine";

declare global {
  interface Window {
    formaCaptureStoryShot: (stage: StoryStage, seconds: number,pass?:StoryDiagnosticPass) => Promise<string | null>;
    formaStoryCaptureError?:string;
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
