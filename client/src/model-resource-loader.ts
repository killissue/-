// Shared verifier and loader for the model library and the story studio.
// No remote URLs, scripts, or sidecar files; the original is not altered.
import * as THREE from "three";
import {GLTFLoader} from "three/addons/loaders/GLTFLoader.js";
import {inspectGlbBuffer} from "../../shared/glb-inspect.mjs";
import {isLocalModelFile} from "../../shared/design-resources.mjs";
import { apiFetch } from "./control-auth";

const maxBytes=64*1024*1024;
export function disposeModel(root:THREE.Object3D){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
  root.traverse(node=>{
    if(!(node instanceof THREE.Mesh))return;
    geometries.add(node.geometry);
    if(node instanceof THREE.SkinnedMesh)node.skeleton.dispose();
    for(const material of Array.isArray(node.material)?node.material:[node.material]){
      materials.add(material);
      for(const value of Object.values(material))if(value instanceof THREE.Texture)textures.add(value);
    }
  });
  for(const texture of textures)texture.dispose();
  for(const material of materials)material.dispose();
  for(const geometry of geometries)geometry.dispose();
}

export async function loadModelOriginal(ref:string,sha256:string,signal:AbortSignal,expectedBytes?:number){
  if(!isLocalModelFile(ref)||!(/^[a-f0-9]{64}$/.test(sha256)))throw Error("模型原件引用无效");
  const response=await apiFetch(ref,{signal,redirect:"error"});
  if(!response.ok)throw Error("模型原件读取失败");
  const length=Number(response.headers.get("content-length"));
  if(length>maxBytes||(expectedBytes!==undefined&&length&&length!==expectedBytes))throw Error("模型文件大小不符");
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength>maxBytes||(expectedBytes!==undefined&&bytes.byteLength!==expectedBytes))throw Error("模型文件大小不符");
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
  if(digest!==sha256)throw Error("模型文件已变化，请核对原件");
  // Even an imported draft must not ask GLTFLoader to fetch external assets.
  inspectGlbBuffer(new Uint8Array(bytes));
  signal.throwIfAborted();
  const result=await new GLTFLoader().parseAsync(bytes,"");
  try {
    signal.throwIfAborted();
    // GLTFLoader can resolve a scene even when a texture failed (null).
    // Never certify such a preview as the real authored material.
    const textures=await result.parser.getDependencies("texture");
    if(textures.some(texture=>!(texture instanceof THREE.Texture)))throw Error("模型贴图未完整载入");
    signal.throwIfAborted();
    if(new THREE.Box3().setFromObject(result.scene).isEmpty())throw Error("模型没有可见几何体");
    return result.scene;
  }catch(error){disposeModel(result.scene);throw error;}
}
