import { rm } from "node:fs/promises";
import { McpSession, runtimeOptions, toolData } from "../scripts/lib/67js-runtime.mjs";
import { studioMotionEnd } from "../shared/studio3d";

type Engine = { session: McpSession; jobs: string; version: string; backend: string; scene?: { json: string; id: string } };
type FinishPreview = (result: "success" | "failed", detail?: { error_code: string }) => Promise<void>;

export class StudioRenderer {
  private engine?: Engine;
  private idle?: ReturnType<typeof setTimeout>;
  private rendering = false;

  constructor(private root: string, private dataDirectory: string) {}

  async close() {
    clearTimeout(this.idle);
    const engine = this.engine;
    this.engine = undefined;
    if (!engine) return;
    await engine.session.close();
    await rm(engine.jobs, { recursive: true, force: true }).catch(() => undefined);
  }

  async preview(recipe: Record<string, unknown>, time: number, trace?: (version: string, backend: string) => FinishPreview) {
    if (this.rendering) return null;
    this.rendering = true;
    clearTimeout(this.idle);
    let finish: FinishPreview | undefined;
    try {
      if (!this.engine) {
        const command = Bun.which(process.platform === "win32" ? "node.exe" : "node");
        if (!command) throw new Error("未找到本机 Node.js。请先运行 Forma 依赖检测。");
        const options = runtimeOptions(this.root, "studio", this.dataDirectory);
        const session = new McpSession({ ...options, command });
        this.engine = { session, jobs: options.jobs, version: options.version, backend: options.backend };
        finish = trace?.(options.version, options.backend);
        await session.initialize(10_000);
      }
      const engine = this.engine;
      finish ??= trace?.(engine.version, engine.backend);
      const json = JSON.stringify(recipe);
      if (engine.scene?.json !== json) {
        if (engine.scene) await engine.session.call("scene_dispose", { sessionId: engine.scene.id }, 10_000);
        const created = toolData(await engine.session.call("scene_create", { recipe }, 30_000)) as { sessionId: string };
        engine.scene = { json, id: created.sessionId };
      }
      const end = studioMotionEnd(recipe);
      const image = await engine.session.call("scene_look", {
        sessionId: engine.scene.id, width: 864, height: 486, ...(end ? { motionTime: Math.min(time, end) } : {}),
      }, 22_000) as { content?: { type: string; mimeType?: string; data?: string }[] };
      const png = image.content?.find(item => item.type === "image" && item.mimeType === "image/png");
      if (!png?.data) throw new Error("67js 没有返回预览图。");
      await finish?.("success");
      return Uint8Array.from(Buffer.from(png.data, "base64"));
    } catch (error) {
      await finish?.("failed", { error_code: "studio_preview_failed" });
      await this.close();
      throw error;
    } finally {
      this.rendering = false;
      if (this.engine) this.idle = setTimeout(() => void this.close(), 45_000);
      this.idle?.unref();
    }
  }
}
