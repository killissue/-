import {createRenderLook} from "./render-look";
import {configureNativeSurface,createGroundReflection} from "./native-surface-effects";
import {adaptiveQuality,effectiveQuality,qualityBudget,type RenderDirection} from "../../../shared/render-direction";
import {graphicNode} from "./graphic";
import {transferLayer} from "./transfer-layer";
import {sampleTracks} from "../../../shared/spatial-field";
import {spring} from "./spring";
import {createStoryStageArt} from "../../../shared/story-stage-art";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createStoryModelPool } from "./story-model-pool";
import {createStoryFaceMorph} from "./story-face-morph";
import type {FaceValues} from "../../../shared/skeletal-motion/facial-expression";
import { createStoryRig,type StoryRigReport } from "./story-model-rig";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { DEFAULT_STORY_STAGE_ENVIRONMENT, evaluateStoryStage, type StoryStage, type StoryStageEnvironment, type StoryStageVector } from "../../../shared/story-stage";

type Sample = ReturnType<typeof evaluateStoryStage>["objects"][number];
export type StoryViewportView = "editor" | "shot";
export type StoryDiagnosticPass="beauty"|"clay"|"wire";
export type StoryTransformTool = "translate" | "rotate" | "scale";
export type StoryTransformPose = {position:StoryStageVector;rotation:StoryStageVector;scale?:StoryStageVector};
export type StoryTransformCallback = (id:string, pose:StoryTransformPose, final:boolean) => void;
export type StoryInspectionCamera = {position:StoryStageVector;target:StoryStageVector;fov:number};
type Pose = (gesture: Sample["gesture"], time: number, face?:FaceValues) => void;
type StageNode = {
  object: THREE.Group;
  kind: Sample["kind"];
  material?: THREE.MeshStandardMaterial|THREE.MeshBasicMaterial|THREE.MeshToonMaterial;
  dispose?:()=>void;
  lookKey?:string;
  modelKey?:string;
  modelState?:"loading"|"ready"|"error";
  modelError?:string;
  ready?:Promise<void>;
  releaseModel?:()=>void;
  rig?:ReturnType<typeof createStoryRig>;
  rigError?:string;
  faceMorph?:ReturnType<typeof createStoryFaceMorph>;
  faceError?:string;
  latest?:{sample:Sample;time:number};
  pose?: Pose;
};
const DEG = Math.PI / 180;
const SHOT_LOOK_FALLBACK = new THREE.Vector3(0, 0, -1);
const LEGACY_FOG_COLOR = "#29343d";


export function createStoryViewport(
  host: HTMLElement,
  onPick: (id: string | null) => void,
  onAvailability: (available: boolean) => void,
  onTransform: StoryTransformCallback,
  onModels?: (loading:number,errors:string[])=>void,
  onRigs?: (reports:Record<string,StoryRigReport>)=>void,
  onQuality?: (quality:"draft"|"balanced"|"final"|null)=>void,
) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden","true");
  canvas.style.cssText = "display:block;position:absolute;inset:0;width:100%;height:100%;touch-action:none;";
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const background = new THREE.Color(DEFAULT_STORY_STAGE_ENVIRONMENT.background_color);
  const fog = new THREE.Fog(LEGACY_FOG_COLOR, 26, 300);
  scene.background = background;
  scene.fog = fog;
  const art = createStoryStageArt(scene,DEFAULT_STORY_STAGE_ENVIRONMENT.floor_color);
  const responses=new Map<THREE.Object3D,{amount:number;effect:string}>();
  let meadow:ReturnType<typeof spring>|undefined,styled=false;
  const hemi = new THREE.HemisphereLight("#e5edf4", "#8b7365", 2.0);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(DEFAULT_STORY_STAGE_ENVIRONMENT.light_color, DEFAULT_STORY_STAGE_ENVIRONMENT.light_intensity);
  key.position.fromArray(DEFAULT_STORY_STAGE_ENVIRONMENT.light_position);
  key.castShadow = true;
  key.shadow.mapSize.set(1024,1024);
  const shadow = key.shadow.camera;
  shadow.left = shadow.bottom = -12;
  shadow.right = shadow.top = 12;
  shadow.near = .35;
  shadow.far = 40;
  key.shadow.bias = -.0003;
  key.shadow.normalBias = .023;
  key.shadow.radius = 2;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight("#9dc3f2", DEFAULT_STORY_STAGE_ENVIRONMENT.fill_intensity);
  fill.position.set(6,5,-3);
  scene.add(fill);
  const rim=new THREE.DirectionalLight("#ffe7bd",0);rim.position.set(-5,6,-7);scene.add(rim);
  let direction:RenderDirection|undefined,storySeconds=0,reflection:ReturnType<typeof createGroundReflection>|undefined,lookPipeline:ReturnType<typeof createRenderLook>|undefined;
  const adaptive=adaptiveQuality();let lastDraw=0,previewRatio=-1,shadowMapSize=1024;

  let appliedEnvironment: StoryStageEnvironment = DEFAULT_STORY_STAGE_ENVIRONMENT;
  function applyEnvironment(environment = DEFAULT_STORY_STAGE_ENVIRONMENT) {
    if (environment === appliedEnvironment) return;
    appliedEnvironment = environment;
    art.setFloorColor(environment.floor_color);
    background.set(environment.background_color);
    fog.color.set(environment.background_color.toLowerCase() === DEFAULT_STORY_STAGE_ENVIRONMENT.background_color
      ? LEGACY_FOG_COLOR : environment.background_color);
    key.color.set(environment.light_color);
    key.intensity=environment.light_intensity;
    fill.intensity=environment.fill_intensity;
    key.position.fromArray(environment.light_position);
    // The light aims at the existing set origin. Keep the set within its
    // orthographic shadow volume even after moving the source much farther out.
    const far = Math.max(40, key.position.distanceTo(key.target.position) + 24);
    if (shadow.far !== far) {
      shadow.far=far;
      shadow.updateProjectionMatrix();
    }
  }

  const inspection = new THREE.PerspectiveCamera(42,1,.04,420);
  const shot = new THREE.PerspectiveCamera(45,1,.04,420);
  inspection.position.set(7.9,5.2,8.6);
  // Register this first: a gizmo press must disable orbit before OrbitControls sees it.
  const transform = new TransformControls(inspection,canvas);
  transform.enabled=false;
  transform.setSize(.88);
  Object.assign(transform,{minX:-100,minY:-100,minZ:-100,maxX:100,maxY:100,maxZ:100});
  const manipulator = transform.getHelper();
  scene.add(manipulator);
  const orbit = new OrbitControls(inspection,canvas);
  orbit.target.set(0,.92,0);
  orbit.minDistance = 1.35;
  orbit.maxDistance = 36;
  orbit.maxPolarAngle = Math.PI*.485;
  orbit.enableDamping = false;
  orbit.update();

  const nodes = new Map<string, StageNode>();
  const transfers=transferLayer(scene,nodes);
  const models=createStoryModelPool();
  const box = new THREE.Box3();
  const outline = new THREE.Box3Helper(box, "#f1b573");
  scene.add(outline);
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const look = new THREE.Vector3();

  let mode: StoryViewportView = "editor";
  let activeId: string | null = null;
  let faceFocusId:string|null=null;
  const normalOrbitMin=1.35;
  let previousInspection:{position:THREE.Vector3;target:THREE.Vector3}|null=null;
  let allowInspectionTransform=false;
  let pending = 0;
  let width = 0,height = 0;
  let disposed = false;
  let contextLost = false;
  let pointer: { id:number; x:number; y:number } | null = null;
  let activeTransform:{id:string;object:THREE.Object3D;initial:StoryTransformPose} | null=null;
  const vector=(x:number,y:number,z:number):StoryStageVector=>[x,y,z].map(value=>Number(value.toFixed(5))) as StoryStageVector;
  const poseOf=(object:THREE.Object3D):StoryTransformPose=>({
    position:vector(object.position.x,object.position.y,object.position.z),
    rotation:vector(object.rotation.x/DEG,object.rotation.y/DEG,object.rotation.z/DEG),
    ...(transform.mode==="scale"&&{scale:vector(...([object.scale.x,object.scale.y,object.scale.z].map(value=>Math.min(40,Math.max(.05,value))) as StoryStageVector))}),
  });
  function cancelTransform() {
    if (!activeTransform) return;
    activeTransform=null;
    transform.reset();
    transform.pointerUp(null);
  }
  const drawingCamera = () => mode==="editor" ? inspection : shot;
  const schedule = () => { if (!pending && !disposed) pending = requestAnimationFrame(()=>draw()); };
  function draw(capture=false,diagnostic=false) {
    pending = 0;
    if (disposed || contextLost) return;
    const now=performance.now();
    if(direction?.quality==="auto"&&!capture&&lastDraw)adaptive.observe(now-lastDraw);
    if(!capture)lastDraw=now;
    const effective=direction?effectiveQuality(direction,adaptive.level,capture):undefined;
    const budget=effective?qualityBudget[effective]:null;
    const ratio=direction?(capture?1:Math.min(window.devicePixelRatio||1,budget!.pixelRatio)):Math.min(window.devicePixelRatio||1,1.5);
    if(previewRatio!==ratio){renderer.setPixelRatio(ratio);previewRatio=ratio;width=0;height=0;}
    renderer.toneMappingExposure=direction&&!diagnostic?direction.exposure:1.16;
    const shadowSize=budget?.shadowSize??1024;renderer.shadowMap.enabled=shadowSize>0;
    if(shadowSize&&shadowMapSize!==shadowSize){key.shadow.map?.dispose();key.shadow.map=null;key.shadow.mapSize.set(shadowSize,shadowSize);shadowMapSize=shadowSize;}
    rim.intensity=direction&&!diagnostic?direction.rim:0;
    // Derive from the base distances every draw; repeated scrubbing must not accumulate fog.
    const mist=direction&&!diagnostic?direction.mist:0;
    fog.near=(styled?10:26)*(1-.65*mist);
    fog.far=(styled?36:300)*(1-.80*mist);
    meadow?.quality(budget?.density??1,direction?.detail??0);
    if(direction){host.dataset.renderQuality=effective!;host.dataset.renderDensity=String(budget!.density);}
    else {delete host.dataset.renderQuality;delete host.dataset.renderDensity;}
    onQuality?.(effective??null);
    const w = Math.max(1,host.clientWidth), h = Math.max(1,host.clientHeight);
    if (width !== w || height !== h) {
      width=w;height=h;
      renderer.setSize(w,h,false);
      for (const camera of [inspection,shot]) {
        camera.aspect=w/h;
        camera.updateProjectionMatrix();
      }
    }
    const camera = drawingCamera();
    const grain=diagnostic?0:direction?.world_grain??0;
    const slope=!diagnostic&&direction?.slope_shadows===true;
    configureNativeSurface(art.floor.material,grain,slope);
    for(const node of nodes.values())if(node.kind!=="actor"&&node.kind!=="model"&&node.material instanceof THREE.MeshStandardMaterial)
      configureNativeSurface(node.material,grain,slope);
    const reflect=direction?.floor_reflection??0;
    if(reflect>0&&!diagnostic){
      reflection??=createGroundReflection(scene,[art.grid,manipulator,outline]);
      reflection.configure(w,h,effective??"balanced",reflect,direction?.reflection_ripple??0,storySeconds,camera.position.y>.005);
    }else if(reflection){
      if(!reflect){reflection.dispose();reflection=undefined;}
      else reflection.configure(w,h,effective??"balanced",reflect,0,storySeconds,false);
    }
    host.dataset.storyCamera = camera.position.toArray().map(value=>value.toFixed(3)).join(",");
    const selection = activeId ? nodes.get(activeId) : undefined;
    outline.visible = mode==="editor" && !faceFocusId && !!selection && (!selection.modelState||selection.modelState==="ready");
    if (outline.visible && selection) box.setFromObject(selection.object).expandByScalar(.031);
    art.grid.visible = !styled && mode === "editor" && !faceFocusId;
    // Render-only transforms never enter authored keys or the inspector.
    const restore:Array<()=>void>=[];
    try {
      for(const [obj,{amount,effect}] of responses){
        if(amount>=1||obj===activeTransform?.object)continue;
        const y=obj.position.y,scale=obj.scale.clone(),orientation=obj.quaternion.clone(),visible=obj.visible;
        restore.push(()=>{obj.position.y=y;obj.visible=visible;obj.scale.copy(scale);obj.quaternion.copy(orientation);obj.updateMatrixWorld(true)});
        if(amount<=.0001){obj.visible=false;continue}
        if(effect==="生长"){obj.scale.y*=amount;obj.position.y*=amount;}
        else obj.scale.multiplyScalar(amount);
        if(effect==="旋入")obj.rotateY((1-amount)*Math.PI);
      }
      transfers.paint(restore);
      if(direction&&budget?.post&&!diagnostic){
        lookPipeline??=createRenderLook(renderer,scene,camera);
        lookPipeline.setSize(w,h,ratio);lookPipeline.draw(camera,direction);
      }else renderer.render(scene,camera);
    } finally {for(const reset of restore)reset()}

  }
  const resize = new ResizeObserver(schedule);
  resize.observe(host);
  orbit.addEventListener("change",schedule);
  transform.addEventListener("change",schedule);
  transform.addEventListener("dragging-changed",()=>{
    orbit.enabled = mode==="editor" && !transform.dragging;
  });
  transform.addEventListener("mouseDown",()=>{
    const object=transform.object;
    const id=object?.userData.storyId;
    if (mode!=="editor" || !object || typeof id!=="string") return;
    const initial=poseOf(object);
    activeTransform={id,object,initial};
    onTransform(id,initial,false);
  });
  transform.addEventListener("mouseUp",()=>{
    const drag=activeTransform;
    activeTransform=null;
    if (!drag) return;
    const next=poseOf(drag.object);
    if(next.scale)drag.object.scale.fromArray(next.scale);
    if (next.position.some((value,i)=>value!==drag.initial.position[i]) ||
      next.rotation.some((value,i)=>value!==drag.initial.rotation[i]) || next.scale?.some((value,i)=>value!==drag.initial.scale?.[i])) onTransform(drag.id,next,true);
  });

  const pointerDown = (event:PointerEvent) => {
    pointer = mode==="editor" && !transform.dragging && event.isPrimary && event.button===0 ? {id:event.pointerId,x:event.clientX,y:event.clientY} : null;
  };
  const pointerCancel = () => { pointer = null; cancelTransform(); };
  const pointerUp = (event:PointerEvent) => {
    const begin = pointer;
    pointer=null;
    if (mode!=="editor" || !begin || begin.id!==event.pointerId || Math.hypot(event.clientX-begin.x,event.clientY-begin.y)>6) return;
    const bounds=canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    ndc.set((event.clientX-bounds.left)/bounds.width*2-1,1-(event.clientY-bounds.top)/bounds.height*2);
    scene.updateMatrixWorld(true);
    inspection.updateMatrixWorld();
    ray.setFromCamera(ndc,inspection);
    let picked:THREE.Object3D | null | undefined = ray.intersectObjects([...nodes.values()].map(item=>item.object),true)[0]?.object;
    while (picked && typeof picked.userData.storyId !== "string") picked=picked.parent;
    onPick(typeof picked?.userData.storyId==="string" ? picked.userData.storyId : null);
  };
  canvas.addEventListener("pointerdown",pointerDown);
  canvas.addEventListener("pointerup",pointerUp);
  canvas.addEventListener("pointercancel",pointerCancel);
  canvas.addEventListener("lostpointercapture",pointerCancel);
  const lose = (event:Event) => { event.preventDefault(); contextLost=true; onAvailability(false); };
  const restore = () => { contextLost=false; onAvailability(true); schedule(); };
  canvas.addEventListener("webglcontextlost",lose);
  canvas.addEventListener("webglcontextrestored",restore);

  let priorRigReport="";
  function modelStatus(){
    const states=[...nodes.values()];
    const loading=states.filter(node=>node.modelState==="loading").length;
    const errors=states.flatMap(node=>node.modelState==="error"?[node.modelError??"模型加载失败"]:node.rigError?[node.rigError]:node.faceError?[node.faceError]:[]);
    host.dataset.storyModels=errors.length?"error":loading?"loading":"ready";
    onModels?.(loading,errors);
    if(onRigs){
      const reports=Object.fromEntries([...nodes].flatMap(([id,node])=>node.rig&&node.modelKey?[[id,{modelKey:node.modelKey,bones:node.rig.catalog,active:node.rig.active&&!node.rigError,morphNames:node.faceMorph?.names??[],...(node.faceError&&{faceError:node.faceError}),...(node.rigError&&{error:node.rigError})}]]:[]));
      const signature=JSON.stringify(reports);
      if(signature!==priorRigReport){priorRigReport=signature;onRigs(reports);}
    }
    return {loading,errors};
  }
  function release(node:StageNode) {
    scene.remove(node.object);
    node.rig?.dispose();
    node.faceMorph?.reset();
    if(node.modelKey)node.object.traverse(child=>{if(child instanceof THREE.SkinnedMesh)child.skeleton.dispose();});
    node.releaseModel?.();
    node.dispose?.();
    node.material?.dispose();
  }
  function sampleRig(node:StageNode,sample:Sample,time:number){
    node.latest={sample,time};
    if(!node.rig)return;
    try{
      node.rig.apply(sample.rig??null,sample.gesture,time);
      node.rigError=undefined;
    }catch(error){
      node.rigError=sample.name+" · 骨骼映射："+(error instanceof Error?error.message:String(error));
    }
  }
  function sampleMorph(node:StageNode,sample:Sample){
    if(!node.faceMorph)return;
    try{node.faceMorph.apply(sample.faceBinding,sample.face);node.faceError=undefined;}
    catch(error){node.faceError=sample.name+" · 表情映射："+(error instanceof Error?error.message:String(error));}
  }
  function mountModel(node:StageNode,sample:Sample){
    if(!sample.model)return;
    node.modelState="loading";
    const handle=models.acquire(sample.model);
    node.releaseModel=handle.release;
    node.ready=handle.ready.then(instance=>{
      if(disposed||nodes.get(sample.id)!==node){instance.traverse(child=>{if(child instanceof THREE.SkinnedMesh)child.skeleton.dispose();});return;}
      node.object.add(instance);
      node.rig=createStoryRig(instance,node.object);
      node.faceMorph=createStoryFaceMorph(instance);
      if(node.latest){sampleRig(node,node.latest.sample,node.latest.time);sampleMorph(node,node.latest.sample);}
      node.modelState="ready";modelStatus();schedule();
    }).catch(error=>{
      if(disposed||nodes.get(sample.id)!==node)return;
      node.modelState="error";node.modelError=sample.name+"："+(error instanceof Error?error.message:String(error));
      modelStatus();schedule();
    });
  }
  function restoreFaceInspection(){
    faceFocusId=null;orbit.minDistance=normalOrbitMin;
    if(previousInspection){inspection.position.copy(previousInspection.position);orbit.target.copy(previousInspection.target);previousInspection=null;orbit.update();}
  }
  function positionFaceInspection(id:string){
    const node=nodes.get(id),head=node?.object.getObjectByName("forma-actor-head");if(!node||!head)return;
    node.object.updateWorldMatrix(true,true);
    const target=head.getWorldPosition(new THREE.Vector3()),forward=new THREE.Vector3(0,0,1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    const size=node.object.getWorldScale(new THREE.Vector3()),distance=Math.max(.12,.31*Math.max(size.x,size.y,size.z)/Math.tan(inspection.fov*DEG*.5));
    orbit.minDistance=Math.max(.05,distance*.40);orbit.target.copy(target);
    inspection.position.copy(target).addScaledVector(forward,distance);inspection.lookAt(target);orbit.update();
  }
  return {
    update(stage:StoryStage, time:number, view:StoryViewportView, selection:string|null,
      tool:StoryTransformTool, canTransform:boolean) {
      allowInspectionTransform=canTransform;
      if(faceFocusId&&(faceFocusId!==selection||view!=="editor"))restoreFaceInspection();
      const enableTransform=view==="editor" && canTransform && !!selection && faceFocusId!==selection;
      if (!enableTransform || activeTransform?.id!==selection || transform.mode!==tool) cancelTransform();
      mode=view;
      activeId=selection;
      orbit.enabled=view==="editor" && !transform.dragging;
      transform.enabled=enableTransform;
      if (transform.mode!==tool) transform.setMode(tool);

      if(direction?.quality!==stage.render_direction?.quality){adaptive.reset();lastDraw=0;}
      direction=stage.render_direction;storySeconds=time;
      applyEnvironment(stage.environment);
      if(stage.spring&&stage.spring.mode!=="关")meadow??=spring(scene);
      transfers.update(stage.transfers,time);
      const stack=sampleTracks(stage,time);
      const palette=meadow?.update(stage.spring,time,stage.duration,stack.tracks);
      if(palette||styled){
       const env=stage.environment??DEFAULT_STORY_STAGE_ENVIRONMENT;
       styled=!!palette;
       background.set(palette?.sky??env.background_color);
       fog.near=palette?10:26;fog.far=palette?36:300;
       fog.color.set(palette?.air??(env.background_color.toLowerCase()===DEFAULT_STORY_STAGE_ENVIRONMENT.background_color?LEGACY_FOG_COLOR:env.background_color));
       art.setFloorColor(stage.spring?.set==="仅对象"?env.floor_color:palette?.floor??env.floor_color);key.color.set(palette?.sun??env.light_color);
       key.intensity=env.light_intensity*(palette?.night ? .38 : 1);
       hemi.intensity=palette?.night ? .48 : palette?.dusk ? 1.35 : 2;
       hemi.color.set(palette?.air??"#e5edf4");fill.intensity=env.fill_intensity*(palette?.night ? .3 : 1);
      }
      const frame=evaluateStoryStage(stage,time);
      responses.clear();
      const field=stack.main;
      const existing = new Set<string>();
      for (const sample of frame.objects) {
        existing.add(sample.id);
        let node=nodes.get(sample.id);
        const modelKey=sample.model?sample.model.ref+":"+sample.model.sha256:undefined;
        const graphic=stage.objects.find(o=>o.id===sample.id)?.graphic;
        const lookKey=graphic?JSON.stringify(graphic):sample.actorLook||sample.surfaceProfile?JSON.stringify([sample.actorLook,sample.surfaceProfile]):undefined;
        if (!node || node.kind!==sample.kind || node.modelKey!==modelKey || node.lookKey!==lookKey) {
          if (node) {
            if (transform.object===node.object) {cancelTransform();transform.detach();}
            release(node);
          }
          node=graphic?graphicNode(graphic,sample.color):art.build(sample);
          node.object.userData.storyId=sample.id;node.object.userData.graphic=!!graphic;
          nodes.set(sample.id,node);
          scene.add(node.object);
          node.modelKey=modelKey;node.lookKey=lookKey;
          if(sample.kind==="model")mountModel(node,sample);
        }
        const anchor=field&&stage.objects.find(o=>o.id===sample.id);
        if(field&&anchor?.field_response&&anchor.field_response!=="不参与"){
          responses.set(node.object,{amount:stack.amount(anchor),effect:anchor.field_response});
        }
        node.material?.color.set(sample.color);
        if (node.object!==activeTransform?.object) {
          node.object.position.fromArray(sample.position);
          node.object.rotation.set(sample.rotation[0]*DEG,sample.rotation[1]*DEG,sample.rotation[2]*DEG);
          node.object.scale.fromArray(sample.scale);
        }
        node.pose?.(sample.gesture,time,sample.face);
        if(sample.kind==="model"){sampleRig(node,sample,time);sampleMorph(node,sample);}
      }
      for (const [id,node] of nodes) if (!existing.has(id)) {
        if (transform.object===node.object) {cancelTransform();transform.detach();}
        release(node);
        nodes.delete(id);
      }
      const selected=enableTransform && selection ? nodes.get(selection)?.object : undefined;
      if (selected && transform.object!==selected) transform.attach(selected);
      if (!selected && transform.object) transform.detach();
      shot.position.fromArray(frame.camera.position);
      look.fromArray(frame.camera.target);
      if (look.distanceToSquared(shot.position)<1e-8) look.copy(shot.position).add(SHOT_LOOK_FALLBACK);
      shot.lookAt(look);
      for (const camera of [inspection,shot]) if (camera.fov!==frame.camera.fov) {
        camera.fov=frame.camera.fov;
        camera.updateProjectionMatrix();
      }
      if(faceFocusId&&view==="editor")positionFaceInspection(faceFocusId);
      modelStatus();schedule();
    },
    async waitForModels(){
      await Promise.all([...nodes.values()].flatMap(node=>node.ready?[node.ready]:[]));
      const status=modelStatus();
      if(status.loading||status.errors.length)throw Error(status.errors.join("；")||"模型尚未加载完成");
    },
    captureShot(pass:StoryDiagnosticPass="beauty"): string | null {
      if (mode!=="shot" || disposed || contextLost || !host.clientWidth || !host.clientHeight || [...nodes.values()].some(node=>(node.modelState&&node.modelState!=="ready")||!!node.rigError||!!node.faceError)) return null;
      // Read in the same turn as render; WebGL may discard its drawing buffer
      // after compositing. The editor still uses its usual rAF rendering.
      cancelAnimationFrame(pending);
      // Temporary diagnostic materials, never saved or assigned to the meshes.
      const oldMaterial=scene.overrideMaterial,oldBackground=scene.background;
      const debug=pass==="clay"?new THREE.MeshStandardMaterial({color:"#a6a6a6",roughness:.85,metalness:0}):
        pass==="wire"?new THREE.MeshBasicMaterial({color:"#ecece5",wireframe:true}):null;
      try{
        if(debug){scene.overrideMaterial=debug;if(meadow)meadow.root.visible=false;}
        if(pass==="wire")scene.background=new THREE.Color("#20262c");
        draw(true,!!debug);
        const png=canvas.toDataURL("image/png");
        return renderer.getContext().isContextLost() || !png.startsWith("data:image/png;base64,") ? null : png;
      }finally{
        scene.overrideMaterial=oldMaterial;scene.background=oldBackground;debug?.dispose();
        if(debug){if(meadow)meadow.root.visible=styled;}if(debug||direction)schedule();
      }
    },
    async capturePathTrace(profile:"still"|"film"="still",denoise=true) {
      if([...nodes.values()].some(n=>n.object.userData.graphic))throw Error("图文对象请使用原生光栅渲染");
      if(transfers.active())throw Error("物体转化需要原生光栅渲染。");
      if(styled||direction)throw Error("空间影响场或 V7 光影后期使用原生光栅，请选择光栅导出。");
      if(disposed||contextLost||activeTransform)throw Error("请结束当前变换并确认三维视口可用。");
      if([...nodes.values()].some(node=>node.lookKey))throw Error("三维清线使用真实背面描边与 WebGL 光栅渲染；当前路径追踪尚不支持背面剔除及赛璐珞材质，请使用原生光栅视频。");
      await Promise.all([...nodes.values()].flatMap(node=>node.ready?[node.ready]:[]));
      if(disposed||modelStatus().loading||modelStatus().errors.length)throw Error("模型尚未就绪。");
      const {renderStoryPathTrace}=await import("./story-path-tracer");
      if(disposed||contextLost)throw Error("三维视口已关闭。");
      // Always trace the authored shot camera, not the free rehearsal camera.
      const camera=shot.clone();camera.aspect=16/9;camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);scene.updateMatrixWorld(true);
      const traced=renderStoryPathTrace(scene,camera,{width:320,height:180,samples:profile==="film"?4:8,bounces:3,seed:173,denoise,exclude:[art.grid,manipulator,outline]});
      const output=document.createElement("canvas");output.width=traced.width;output.height=traced.height;
      const ctx=output.getContext("2d");if(!ctx)throw Error("无法创建路径追踪输出。");
      const buffer=ctx.createImageData(traced.width,traced.height);buffer.data.set(traced.pixels);ctx.putImageData(buffer,0,0);
      return {png:output.toDataURL("image/png"),report:traced.report};
    },
    focusActorFace(id:string):boolean {
      if(!nodes.get(id)?.object.getObjectByName("forma-actor-head")||disposed||contextLost)return false;
      if(!faceFocusId)previousInspection={position:inspection.position.clone(),target:orbit.target.clone()};
      cancelTransform();transform.detach();transform.enabled=false;faceFocusId=id;mode="editor";
      positionFaceInspection(id);schedule();return true;
    },
    clearFaceFocus() {
      if(!faceFocusId)return;restoreFaceInspection();
      if(mode==="editor"&&allowInspectionTransform&&activeId){const node=nodes.get(activeId);if(node){transform.attach(node.object);transform.enabled=true;}}
      schedule();
    },
    getInspectionCamera():StoryInspectionCamera|null {
      if (contextLost || disposed || mode!=="editor") return null;
      const position=vector(inspection.position.x,inspection.position.y,inspection.position.z);
      const target=vector(orbit.target.x,orbit.target.y,orbit.target.z);
      if (![...position,...target].every(value=>Number.isFinite(value) && Math.abs(value)<=100)) return null;
      return {position,target,fov:inspection.fov};
    },
    dispose() {
      disposed=true;
      transfers.dispose();meadow?.dispose();
      cancelAnimationFrame(pending);
      resize.disconnect();
      cancelTransform();
      transform.dispose();
      orbit.dispose();
      canvas.removeEventListener("pointerdown",pointerDown);
      canvas.removeEventListener("pointerup",pointerUp);
      canvas.removeEventListener("pointercancel",pointerCancel);
      canvas.removeEventListener("lostpointercapture",pointerCancel);
      canvas.removeEventListener("webglcontextlost",lose);
      canvas.removeEventListener("webglcontextrestored",restore);
      for (const node of nodes.values()) release(node);
      nodes.clear();
      reflection?.dispose();
      art.dispose();
      outline.dispose();
      key.shadow.dispose();
      lookPipeline?.dispose();renderer.dispose();
      canvas.remove();
    },
  };
}
