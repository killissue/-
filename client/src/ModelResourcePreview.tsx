import {useEffect,useRef,useState} from "react";
import * as THREE from "three";
import {loadModelOriginal,disposeModel} from "./model-resource-loader";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";

// On-demand only: no WebGL contexts, GPU work or byte downloads for closed cards.
export default function ModelResourcePreview({refPath,sha256}:{refPath:string;sha256:string}){
  const host=useRef<HTMLDivElement>(null);
  const [error,setError]=useState("");
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const element=host.current;if(!element)return;
    const controller=new AbortController();
    let renderer:THREE.WebGLRenderer|undefined,controls:OrbitControls|undefined,resize:ResizeObserver|undefined;
    let model:THREE.Object3D|undefined;
    const start=async()=>{
      try{
        model=await loadModelOriginal(refPath,sha256,controller.signal);
        if(controller.signal.aborted){disposeModel(model);model=undefined;return;}
        const bounds=new THREE.Box3().setFromObject(model);
        if(bounds.isEmpty())throw Error("模型没有可显示的几何体");
        const center=bounds.getCenter(new THREE.Vector3()), extent=bounds.getSize(new THREE.Vector3());
        const max=Math.max(extent.x,extent.y,extent.z);
        if(!Number.isFinite(max)||max<=0)throw Error("模型尺寸无效");
        // Normalize only this temporary view, never alter the stored GLB.
        model.position.sub(center);
        const scene=new THREE.Scene(); scene.background=new THREE.Color("#20242d");scene.add(model);
        scene.add(new THREE.HemisphereLight(0xffffff,0x6a7585,2.1));
        const light=new THREE.DirectionalLight(0xffffff,2.5);light.position.set(max,max*2,max*2);scene.add(light);
        const camera=new THREE.PerspectiveCamera(38,1,max/1000,max*100);
        camera.position.set(max*1.6,max*1.2,max*2.3);
        renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
        renderer.domElement.setAttribute("aria-label","可拖动旋转的三维模型预览");
        element.appendChild(renderer.domElement);
        controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,0,0);controls.minDistance=max*.3;controls.maxDistance=max*10;controls.update();
        const draw=()=>renderer?.render(scene,camera);
        const layout=()=>{const width=Math.max(1,element.clientWidth),height=Math.max(1,element.clientHeight);camera.aspect=width/height;camera.updateProjectionMatrix();renderer?.setSize(width,height);draw();};
        controls.addEventListener("change",draw);resize=new ResizeObserver(layout);resize.observe(element);layout();setReady(true);
      }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:String(e));}
    };
    void start();
    return ()=>{controller.abort();resize?.disconnect();controls?.dispose();if(model)disposeModel(model);if(renderer){renderer.domElement.remove();renderer.dispose();renderer.forceContextLoss();}};
  },[refPath,sha256]);
  return <div>
    <div ref={host} style={{width:"100%",height:240,overflow:"hidden",borderRadius:6,background:"#20242d"}}/>
    {error?<p role="alert">{error}。可以下载原件用其他三维工具查看。</p>:!ready?<p role="status">正在校验并加载 GLB…</p>:<small>拖动旋转 · 滚轮缩放 · 原模型未修改</small>}
  </div>;
}
