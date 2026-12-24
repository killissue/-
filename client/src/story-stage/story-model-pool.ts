import * as THREE from "three";
import {clone} from "three/addons/utils/SkeletonUtils.js";
import type {StoryStageModel} from "../../../shared/story-stage";
import {disposeModel,loadModelOriginal} from "../model-resource-loader";

type Loaded={controller:AbortController;refs:number;original?:THREE.Object3D;promise:Promise<THREE.Object3D>};
export function createStoryModelPool(){
  const entries=new Map<string,Loaded>();
  function acquire(pin:StoryStageModel){
    const key=pin.ref+":"+pin.sha256;
    let entry=entries.get(key);
    if(!entry){
      const controller=new AbortController();
      const item:Loaded={controller,refs:0,promise:loadModelOriginal(pin.ref,pin.sha256,controller.signal,pin.bytes).then(root=>{
        if(controller.signal.aborted){disposeModel(root);controller.signal.throwIfAborted();}
        item.original=root;
        return root;
      })};
      entries.set(key,item);entry=item;
    }
    const current=entry;current.refs++;
    let released=false;
    return {
      // Clone object hierarchy/skeleton; share immutable mesh/material data.
      ready:current.promise.then(root=>{
        if(released)throw Error("模型对象已移除");
        const instance=clone(root);
        instance.traverse(node=>{if(node instanceof THREE.Mesh){node.castShadow=true;node.receiveShadow=true;}});
        return instance;
      }),
      release(){
        if(released)return;released=true;
        if(--current.refs===0){
          entries.delete(key);
          current.controller.abort();
          if(current.original)disposeModel(current.original);
        }
      },
    };
  }
  return {acquire};
}
