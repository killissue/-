import { storyStageSchema, type StoryStage } from "../../../shared/story-stage";
import { createStoryViewport } from "./story-viewport-engine";

declare global {
  interface Window {
    formaCaptureStoryShot: (stage: StoryStage, seconds: number) => string | null;
  }
}

// Only paints caller-supplied, validated data. The isolated page cannot open
// projects or run actions: it has no database connection or network API.
window.formaCaptureStoryShot = (input, seconds) => {
  const host = document.getElementById("story-still");
  const parsed = storyStageSchema.safeParse(input);
  if (!host || !parsed.success || !Number.isFinite(seconds) || seconds<0 || seconds>parsed.data.duration) return null;
  let viewport: ReturnType<typeof createStoryViewport> | undefined;
  try {
    viewport = createStoryViewport(host,()=>{},()=>{},()=>{});
    viewport.update(parsed.data,seconds,"shot",null,"translate",false);
    return viewport.captureShot();
  } catch {
    return null;
  } finally {
    viewport?.dispose();
  }
};
