import { Application, BlurFilter, CanvasTextMetrics, Container, Graphics, Sprite, Text, Texture, fontStringFromTextStyle } from "pixi.js";
import { sketchHeights, type SketchDocument, type SketchKeyframe, type SketchShape } from "../../shared/design-sketch";

type Pose = NonNullable<SketchShape["pose"]>;
type PoseTextures = { image: Texture; silhouette: Texture };
export type SketchPoseSources = Partial<Record<Pose, string>>;
type ShapePainter = { view: Container; update: (shape: SketchShape, width: number, height: number, color: string) => void };

export function sketchPoseSources(doc: SketchDocument, sources: Record<Pose, string>): SketchPoseSources {
  const poses: SketchPoseSources = {};
  for (const frame of doc.keyframes) {
    for (const shape of frame.shapes) {
      if (shape.kind === "figure") {
        const pose = shape.pose ?? "front";
        poses[pose] = sources[pose];
      }
    }
  }
  return poses;
}

async function loadPose(url: string): Promise<PoseTextures> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const scale = 768 / Math.max(image.naturalWidth, image.naturalHeight);
  const artwork = document.createElement("canvas");
  artwork.width = Math.round(image.naturalWidth * scale);
  artwork.height = Math.round(image.naturalHeight * scale);
  const mask = artwork.cloneNode() as HTMLCanvasElement;
  const paint = artwork.getContext("2d");
  const stencil = mask.getContext("2d");
  if (!paint || !stencil) throw new Error("无法创建人物剪影");
  paint.drawImage(image, 0, 0, artwork.width, artwork.height);
  stencil.drawImage(artwork, 0, 0);
  stencil.globalCompositeOperation = "source-in";
  stencil.fillStyle = "#ffffff";
  stencil.fillRect(0, 0, mask.width, mask.height);
  return { image: Texture.from(artwork, true), silhouette: Texture.from(mask, true) };
}

function drawGeometry(graphics: Graphics, shape: SketchShape, width: number, height: number, color: string, isShadow: boolean) {
  graphics.clear();
  if(shape.ink){
    const {points,width:size}=shape.ink;
    const [x,y]=points[0]!;
    if(points.length===1) graphics.circle(x*width/100,y*height/100,size/2).fill(color);
    else {
      graphics.moveTo(x*width/100,y*height/100);
      for(const [u,v] of points.slice(1))graphics.lineTo(u*width/100,v*height/100);
      if(shape.ink.paint)graphics.fill(isShadow?color:shape.ink.paint);
      graphics.stroke({color,width:size,cap:"round",join:"round"});
    }
    return;
  }
  if (shape.kind === "rect" || shape.kind === "ellipse") {
    if (shape.kind === "rect") graphics.roundRect(0, 0, width, height, Math.min(width, height, 11));
    else graphics.ellipse(width / 2, height / 2, width / 2, height / 2);
    graphics.fill(color);
    if (shape.border) graphics.stroke({ color: isShadow ? color : shape.stroke, width: 2 });
    return;
  }
  const bar = Math.max(3, Math.min(18, height * 0.18));
  const middle = height / 2;
  const arrow = shape.kind === "arrow";
  graphics.moveTo(0, middle).lineTo(arrow ? Math.max(0, width - bar * 1.1) : width, middle)
    .stroke({ color, width: bar, cap: "round" });
  if (arrow) {
    graphics.poly([width - bar * 2.4, middle - bar * 1.6, width, middle, width - bar * 2.4, middle + bar * 1.6]).fill(color);
  }
}

function createPainter(kind: SketchShape["kind"], poses: Map<Pose, PoseTextures>, resolution: number, isShadow = false): ShapePainter {
  const view = new Container();
  if (kind === "figure") {
    const base = new Sprite();
    const detail = isShadow ? null : new Sprite({ alpha: 0.18 });
    view.addChild(base);
    if (detail) view.addChild(detail);
    return { view, update: (shape, width, height, color) => {
      const textures = poses.get(shape.pose ?? "front");
      if (!textures) throw new Error("缺少草图人物姿态");
      base.texture = textures.silhouette;
      base.tint = color;
      const scale = Math.min(width / base.texture.width, height / base.texture.height);
      const x = (width - base.texture.width * scale) / 2;
      const y = (height - base.texture.height * scale) / 2;
      base.position.set(x, y);
      base.scale.set(scale);
      if (detail) {
        detail.texture = textures.image;
        detail.position.set(x, y);
        detail.scale.set(scale);
      }
    } };
  }
  if (kind === "text") {
    const text = new Text({
      resolution,
      style: { fontFamily: ["Microsoft YaHei", "sans-serif"], fontWeight: "600", whiteSpace: "normal" },
    });
    view.addChild(text);
    return { view, update: (shape, width, height, color) => {
      const fontSize = Math.min(height * 0.65, width / Math.max(1, shape.text.length) * 1.55);
      text.text = shape.text.replace(/\s+/g, " ").trim();
      text.style.fontSize = fontSize;
      text.style.fill = color;
      text.y = height * 0.7 - CanvasTextMetrics.measureFont(fontStringFromTextStyle(text.style)).ascent;
    } };
  }
  const graphics = view.addChild(new Graphics());
  return { view, update: (shape, width, height, color) => drawGeometry(graphics, shape, width, height, color, isShadow) };
}

function createShape(shape: SketchShape, poses: Map<Pose, PoseTextures>, resolution: number) {
  const container = new Container();
  const content = createPainter(shape.kind, poses, resolution);
  const shadow = shape.shadow ? createPainter(shape.kind, poses, resolution, true) : null;
  const blur = shadow ? new BlurFilter({ strength: 6, quality: 2 }) : null;
  if (shadow && blur) {
    shadow.view.position.set(4, 8);
    shadow.view.alpha = 0.52;
    shadow.view.filters = [blur];
    container.addChild(shadow.view);
  }
  container.addChild(content.view);
  return {
    container,
    update(item: SketchShape, logicalHeight: number) {
      const width = item.w * 10;
      const height = item.h * logicalHeight / 100;
      container.pivot.set(width / 2, height / 2);
      container.position.set(item.x * 10 + width / 2, item.y * logicalHeight / 100 + height / 2);
      container.angle = item.rotation;
      container.alpha = item.opacity / 100;
      content.update(item, width, height, item.fill);
      shadow?.update(item, width, height, "#120f18");
    },
    destroy() {
      blur?.destroy();
      container.destroy({ children: true });
    },
  };
}

export async function createPixiSketch(aspect: SketchDocument["aspect"], width: number, height: number, sources: SketchPoseSources) {
  const poses = new Map<Pose, PoseTextures>();
  const app = new Application();
  const layers = new Map<string, ReturnType<typeof createShape>>();
  function destroy() {
    for (const layer of layers.values()) layer.destroy();
    layers.clear();
    for (const pose of poses.values()) {
      pose.image.destroy(true);
      pose.silhouette.destroy(true);
    }
    poses.clear();
    if (app.renderer) app.destroy(true, { children: true });
  }

  try {
    for (const [pose, url] of Object.entries(sources)) poses.set(pose as Pose, await loadPose(url));
    await app.init({ width, height, preference: "webgl", antialias: true, autoStart: false, preserveDrawingBuffer: true });
  } catch (error) {
    destroy();
    throw error;
  }
  const logicalHeight = sketchHeights[aspect];
  const resolution = Math.min(2, width / 1000);
  const canvas = app.canvas as HTMLCanvasElement;
  const scene = app.stage.addChild(new Container());
  scene.scale.set(width / 1000, height / logicalHeight);
  return {
    canvas,
    draw(frame: SketchKeyframe) {
      app.renderer.background.color = frame.background;
      const keys = new Set<string>();
      scene.removeChildren();
      for (const shape of frame.shapes) {
        const key = `${shape.id}:${shape.kind}:${shape.shadow}`;
        keys.add(key);
        let layer = layers.get(key);
        if (!layer) {
          layer = createShape(shape, poses, resolution);
          layers.set(key, layer);
        }
        layer.update(shape, logicalHeight);
        scene.addChild(layer.container);
      }
      for (const [key, layer] of layers) {
        if (keys.has(key)) continue;
        layer.destroy();
        layers.delete(key);
      }
      app.render();
    },
    destroy,
  };
}
