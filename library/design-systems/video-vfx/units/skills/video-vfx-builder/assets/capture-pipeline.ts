// capture-pipeline.ts — 视频特效捕获管线起始代码（路线 A：three.js 舞台内）
//
// 改编自 threejs-aaa-vfx-builder 的管线接线（MIT License，
// Copyright (c) 2026 Majid Manzarpour，仓库 majidmanzarpour/threejs-game-skills）。
// 与游戏版的区别：不用 requestAnimationFrame 实时循环；捕获器逐帧调用
// captureFrame(t)，全部特效先 evaluateAt(t) 再走深度预通道＋HDR 合成器，
// 保证任意帧确定性复现（统一时钟）。
//
// 状态：起始代码，未实测。首用时先以一镜跑通（深度预通道、泛光、冲击波各验一次）
// 再推广，并把实测结果回写 SKILL.md 的状态行。
//
// 依赖：three ^0.184（three/addons/*）。ImpactPostPass 的实现按
// references/video-vfx-pipeline.md 第 4 节的 uniform 契约自备 createImpactPostPass，
// 或从上游 vfx-kit（MIT）拷 ImpactPostPass.ts 后按同契约适配。

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 任何可被片时驱动的特效都实现这个接口（铁律 5）。
export interface VideoVfx {
  evaluateAt(t: number): void;
  dispose(): void;
}

export interface DepthSharedUniforms {
  tDepth: { value: THREE.Texture | null };
  uResolution: { value: THREE.Vector2 };
  uCameraNear: { value: number };
  uCameraFar: { value: number };
  uHasDepth: { value: number };
}

export interface CapturePipeline {
  depthShared: DepthSharedUniforms;
  bloomPass: UnrealBloomPass;
  impactPass: ShaderPass;
  captureFrame: (t: number) => void;
  resize: (w: number, h: number) => void;
  dispose: () => void;
}

export function createCapturePipeline(opts: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  opaqueGroup: THREE.Object3D; // 写深度：地形/建筑/角色/道具
  vfxRootGroup: THREE.Object3D; // 读深度：全部透明特效
  effects: VideoVfx[];
  createImpactPostPass: (aspect: number) => ShaderPass;
  width: number;
  height: number;
  enableDepthPass?: boolean; // 预览档传 false
}): CapturePipeline {
  const { renderer, scene, camera, vfxRootGroup, effects } = opts;
  const enableDepthPass = opts.enableDepthPass ?? true;

  // 1. 不透明深度预通道目标（WebGL2 FloatType DepthTexture）
  const drawBuf = new THREE.Vector2();
  renderer.getDrawingBufferSize(drawBuf);

  const depthTarget = new THREE.WebGLRenderTarget(drawBuf.x, drawBuf.y, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  depthTarget.depthTexture = new THREE.DepthTexture(
    drawBuf.x,
    drawBuf.y,
    THREE.FloatType,
  );
  depthTarget.depthTexture.format = THREE.DepthFormat;

  const depthShared: DepthSharedUniforms = {
    tDepth: { value: depthTarget.depthTexture },
    uResolution: { value: drawBuf.clone() },
    uCameraNear: { value: camera.near },
    uCameraFar: { value: camera.far },
    uHasDepth: {
      value: enableDepthPass && renderer.capabilities.isWebGL2 ? 1.0 : 0.0,
    },
  };

  // 2. HDR MSAA 合成器（HalfFloat 保住 >1.0 的值，选择性泛光才成立）
  const hdrTarget = new THREE.WebGLRenderTarget(opts.width, opts.height, {
    type: THREE.HalfFloatType,
    samples: renderer.capabilities.isWebGL2 ? 4 : 0,
  });
  const composer = new EffectComposer(renderer, hdrTarget);
  composer.addPass(new RenderPass(scene, camera));

  // 选择性泛光：只有 >1.06 的 HDR 像素发光；半径收紧，画面不糊。
  // 高潮帧可把 strength 动态抬到 ~0.55（由特效强度曲线驱动）。
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(opts.width, opts.height),
    0.32, // strength
    0.28, // radius
    1.06, // threshold
  );
  composer.addPass(bloomPass);

  // 色调映射＋sRGB 在光学冲击叠加之前完成
  composer.addPass(new OutputPass());

  const impactPass = opts.createImpactPostPass(opts.width / opts.height);
  composer.addPass(impactPass);

  // 3. 逐帧捕获：先求值，再预通道（隐藏特效组防反馈回路），再合成。
  function captureFrame(t: number): void {
    for (const fx of effects) fx.evaluateAt(t);

    if (depthShared.uHasDepth.value > 0.5) {
      vfxRootGroup.visible = false;
      renderer.setRenderTarget(depthTarget);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      vfxRootGroup.visible = true;
    }
    composer.render();
  }

  function resize(w: number, h: number): void {
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
    renderer.getDrawingBufferSize(drawBuf);
    depthTarget.setSize(drawBuf.x, drawBuf.y);
    depthShared.uResolution.value.copy(drawBuf);
    depthShared.uCameraNear.value = camera.near;
    depthShared.uCameraFar.value = camera.far;
    (impactPass.uniforms as Record<string, { value: number }>).uAspect.value =
      w / Math.max(1, h);
  }

  function dispose(): void {
    for (const fx of effects) fx.dispose();
    depthTarget.dispose();
    hdrTarget.dispose();
    composer.dispose();
  }

  return { depthShared, bloomPass, impactPass, captureFrame, resize, dispose };
}
