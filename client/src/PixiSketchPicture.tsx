import { useLayoutEffect, useRef } from "react";
import type { SketchDocument, SketchKeyframe } from "../../shared/design-sketch";
import { createPixiSketch, type SketchPoseSources } from "./pixi-sketch";

type Props = {
  aspect: SketchDocument["aspect"];
  frame: SketchKeyframe;
  width: number;
  height: number;
  poses: SketchPoseSources;
  onReady: () => void;
  onError: (error: Error) => void;
};

export function PixiSketchPicture({ aspect, frame, width, height, poses, onReady, onError }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<Awaited<ReturnType<typeof createPixiSketch>>>(null);
  const latest = useRef({ frame, onReady, onError });

  useLayoutEffect(() => {
    latest.current = { frame, onReady, onError };
  }, [frame, onReady, onError]);

  useLayoutEffect(() => {
    let disposed = false;
    const lost = () => latest.current.onError(new Error("PixiJS 图形上下文已断开"));
    void createPixiSketch(aspect, width, height, poses).then(instance => {
      if (disposed || !host.current) {
        instance.destroy();
        return;
      }
      renderer.current = instance;
      instance.canvas.style.cssText = "display:block;width:100%;height:auto";
      instance.canvas.setAttribute("aria-hidden", "true");
      instance.canvas.addEventListener("webglcontextlost", lost);
      host.current.replaceChildren(instance.canvas);
      instance.draw(latest.current.frame);
      latest.current.onReady();
    }).catch(error => {
      if (!disposed) latest.current.onError(error instanceof Error ? error : new Error(String(error)));
    });

    return () => {
      disposed = true;
      const instance = renderer.current;
      if (!instance) return;
      instance.canvas.removeEventListener("webglcontextlost", lost);
      instance.destroy();
      renderer.current = null;
    };
  }, [aspect, width, height, poses]);

  useLayoutEffect(() => {
    try {
      renderer.current?.draw(frame);
    } catch (error) {
      latest.current.onError(error instanceof Error ? error : new Error(String(error)));
    }
  }, [frame]);

  return <div ref={host} className="sketch-picture" role="img" aria-label="草图动画画面"
    style={{ aspectRatio: `${width} / ${height}`, background: frame.background }} />;
}
