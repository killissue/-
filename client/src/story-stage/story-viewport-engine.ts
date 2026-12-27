import {sampleActor} from "../../../shared/skeletal-motion/actor-motion.mjs";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createStoryModelPool } from "./story-model-pool";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { DEFAULT_STORY_STAGE_ENVIRONMENT, evaluateStoryStage, type StoryStage, type StoryStageEnvironment, type StoryStageVector } from "../../../shared/story-stage";

type Sample = ReturnType<typeof evaluateStoryStage>["objects"][number];
export type StoryViewportView = "editor" | "shot";
export type StoryDiagnosticPass="beauty"|"clay"|"wire";
export type StoryTransformTool = "translate" | "rotate" | "scale";
export type StoryTransformPose = {position:StoryStageVector;rotation:StoryStageVector;scale?:StoryStageVector};
export type StoryTransformCallback = (id:string, pose:StoryTransformPose, final:boolean) => void;
export type StoryInspectionCamera = {position:StoryStageVector;target:StoryStageVector;fov:number};
type Pose = (gesture: Sample["gesture"], time: number) => void;
type StageNode = {
  object: THREE.Group;
  kind: Sample["kind"];
  material?: THREE.MeshStandardMaterial;
  modelKey?:string;
  modelState?:"loading"|"ready"|"error";
  modelError?:string;
  ready?:Promise<void>;
  releaseModel?:()=>void;
  pose?: Pose;
};
const DEG = Math.PI / 180;
const OPEN_UP = new THREE.Vector3(0, 1, 0);
const SHOT_LOOK_FALLBACK = new THREE.Vector3(0, 0, -1);
const LEGACY_FOG_COLOR = "#29343d";

function createArt(scene: THREE.Scene) {
  const shapes = {
    box: new THREE.BoxGeometry(1, 1, 1),
    sphere: new THREE.SphereGeometry(.5, 32, 24),
    cylinder: new THREE.CylinderGeometry(.5, .5, 1, 32),
    cone: new THREE.ConeGeometry(.5, 1, 32),
  };
  const capsule = new THREE.CapsuleGeometry(.5, 1, 6, 16);
  const sphere = shapes.sphere;
  const dark = new THREE.MeshStandardMaterial({ color: "#222e37", roughness: .79 });
  const joint = new THREE.MeshStandardMaterial({ color: "#a8adad", roughness: .78 });
  const visor = new THREE.MeshStandardMaterial({ color: "#263a44", roughness: .5, metalness: .2 });
  const mark = new THREE.MeshStandardMaterial({ color: "#e1dcca", roughness: .9 });
  const floorMat = new THREE.MeshStandardMaterial({ color: DEFAULT_STORY_STAGE_ENVIRONMENT.floor_color, roughness: .98 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new THREE.GridHelper(24, 24, "#ad9692", "#7b858d");
  grid.position.y = .008;
  grid.material.transparent = true;
  grid.material.opacity = .21;
  grid.material.depthWrite = false;
  scene.add(grid);

  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, group: THREE.Object3D) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }

  function buildActor(root: THREE.Group, suit: THREE.MeshStandardMaterial): Pose {
    const upper = new THREE.Group();
    root.add(upper);
    // Capsules sit on their normalized Y axis, with rounded ends on shoulders and elbows.
    const body = mesh(capsule, suit, upper);
    body.position.set(0, 1.215, 0);
    body.scale.set(.42, .28, .27);
    const waist = mesh(sphere, dark, upper);
    waist.position.set(0, .966, 0);
    waist.scale.set(.322, .195, .217);
    const neck = mesh(shapes.cylinder, joint, upper);
    neck.position.set(0, 1.478, 0);
    neck.scale.set(.109, .143, .109);
    const head = new THREE.Group();
    head.position.set(0, 1.605, .022);
    upper.add(head);
    const skull = mesh(sphere, joint, head);
    skull.scale.set(.25, .307, .238);
    const face = mesh(sphere, visor, head);
    face.position.set(0, .012, .093);
    face.scale.set(.193, .138, .101);
    const cue = mesh(sphere, mark, head);
    cue.position.set(-.043, .027, .142);
    cue.scale.set(.043, .013, .012);

    const arms = [-1, 1].map(side => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * .207, 1.373, 0);
      upper.add(shoulder);
      const ball = mesh(sphere, suit, shoulder);
      ball.scale.set(.157, .156, .149);
      const bicep = mesh(capsule, suit, shoulder);
      bicep.position.y = -.127;
      bicep.scale.set(.126, .115, .135);
      const elbow = new THREE.Group();
      elbow.position.y = -.273;
      shoulder.add(elbow);
      const forearm = mesh(capsule, dark, elbow);
      forearm.position.y = -.094;
      forearm.scale.set(.102, .106, .106);
      const hand = mesh(sphere, joint, elbow);
      hand.position.y = -.224;
      hand.scale.set(.096, .133, .081);
      return { shoulder, elbow };
    });
    const legs = [-1, 1].map(side => {
      const thigh = mesh(capsule, suit, root);
      const shin = mesh(capsule, dark, root);
      const foot = mesh(capsule, dark, root);
      const knee = mesh(sphere, joint, root);
      knee.scale.set(.119, .115, .12);
      // Feet are squashed rounded solids, extending toward the actor's forward (+Z).
      foot.rotateX(Math.PI / 2);
      foot.scale.set(.147, .133, .093);
      return { side, thigh, shin, knee, foot };
    });

    const from = new THREE.Vector3(), to = new THREE.Vector3(), axis = new THREE.Vector3();
    function bone(part: THREE.Mesh, width: number, depth: number) {
      axis.subVectors(to, from);
      const length = axis.length();
      part.position.addVectors(from, to).multiplyScalar(.5);
      part.scale.set(width, (length + width * .5) * .5, depth);
      part.quaternion.setFromUnitVectors(OPEN_UP, axis.normalize());
    }

    return (gesture,time) => {
      const pose=sampleActor(gesture,time);
      upper.position.y=pose.hipY-.85;
      upper.rotation.z=pose.roll;
      head.rotation.y=pose.yaw;
      pose.sides.forEach(({upper,lower,leg},i)=>{
        const {shoulder,elbow}=arms[i]!;
        shoulder.quaternion.copy(upper);
        elbow.quaternion.copy(lower);
        const {thigh,knee,shin,foot}=legs[i]!;
        from.copy(leg.from); to.copy(leg.joint);
        bone(thigh,.164,.150);
        knee.position.copy(to);
        from.copy(to); to.copy(leg.end);
        bone(shin,.123,.128);
        foot.position.copy(leg.end);
        foot.position.y-=.052;
        foot.position.z+=.065;
      });
    };
  }

  function build(sample: Sample): StageNode {
    const object = new THREE.Group();
    object.userData.storyId = sample.id;
    if(sample.kind==="model")return {object,kind:"model"};
    const material = new THREE.MeshStandardMaterial({ color: sample.color, roughness: sample.kind === "actor" ? .74 : .67 });
    const pose = sample.kind === "actor" ? buildActor(object,material) : undefined;
    if (sample.kind !== "actor") mesh(shapes[sample.kind], material,object).position.y = .5;
    return { object, kind:sample.kind, material, pose };
  }

  return {
    grid, build,
    setFloorColor(color: string) { floorMat.color.set(color); },
    dispose() {
      for (const geometry of Object.values(shapes)) geometry.dispose();
      floor.geometry.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      capsule.dispose();
      for (const material of [dark,joint,visor,mark,floorMat]) material.dispose();
    },
  };
}

export function createStoryViewport(
  host: HTMLElement,
  onPick: (id: string | null) => void,
  onAvailability: (available: boolean) => void,
  onTransform: StoryTransformCallback,
  onModels?: (loading:number,errors:string[])=>void,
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
  const art = createArt(scene);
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
  const models=createStoryModelPool();
  const box = new THREE.Box3();
  const outline = new THREE.Box3Helper(box, "#f1b573");
  scene.add(outline);
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const look = new THREE.Vector3();

  let mode: StoryViewportView = "editor";
  let activeId: string | null = null;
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
  const schedule = () => { if (!pending && !disposed) pending = requestAnimationFrame(draw); };
  function draw() {
    pending = 0;
    if (disposed || contextLost) return;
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
    host.dataset.storyCamera = camera.position.toArray().map(value=>value.toFixed(3)).join(",");
    const selection = activeId ? nodes.get(activeId) : undefined;
    outline.visible = mode==="editor" && !!selection && (!selection.modelState||selection.modelState==="ready");
    if (outline.visible && selection) box.setFromObject(selection.object).expandByScalar(.031);
    art.grid.visible = mode === "editor";
    renderer.render(scene,camera);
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

  function modelStatus(){
    const states=[...nodes.values()];
    const loading=states.filter(node=>node.modelState==="loading").length;
    const errors=states.flatMap(node=>node.modelState==="error"?[node.modelError??"模型加载失败"]:[]);
    host.dataset.storyModels=errors.length?"error":loading?"loading":"ready";
    onModels?.(loading,errors);
    return {loading,errors};
  }
  function release(node:StageNode) {
    scene.remove(node.object);
    if(node.modelKey)node.object.traverse(child=>{if(child instanceof THREE.SkinnedMesh)child.skeleton.dispose();});
    node.releaseModel?.();
    node.material?.dispose();
  }
  function mountModel(node:StageNode,sample:Sample){
    if(!sample.model)return;
    node.modelState="loading";
    const handle=models.acquire(sample.model);
    node.releaseModel=handle.release;
    node.ready=handle.ready.then(instance=>{
      if(disposed||nodes.get(sample.id)!==node)return;
      node.object.add(instance);node.modelState="ready";modelStatus();schedule();
    }).catch(error=>{
      if(disposed||nodes.get(sample.id)!==node)return;
      node.modelState="error";node.modelError=sample.name+"："+(error instanceof Error?error.message:String(error));
      modelStatus();schedule();
    });
  }
  return {
    update(stage:StoryStage, time:number, view:StoryViewportView, selection:string|null,
      tool:StoryTransformTool, canTransform:boolean) {
      const enableTransform=view==="editor" && canTransform && !!selection;
      if (!enableTransform || activeTransform?.id!==selection || transform.mode!==tool) cancelTransform();
      mode=view;
      activeId=selection;
      orbit.enabled=view==="editor" && !transform.dragging;
      transform.enabled=enableTransform;
      if (transform.mode!==tool) transform.setMode(tool);

      applyEnvironment(stage.environment);
      const frame=evaluateStoryStage(stage,time);
      const existing = new Set<string>();
      for (const sample of frame.objects) {
        existing.add(sample.id);
        let node=nodes.get(sample.id);
        const modelKey=sample.model?sample.model.ref+":"+sample.model.sha256:undefined;
        if (!node || node.kind!==sample.kind || node.modelKey!==modelKey) {
          if (node) {
            if (transform.object===node.object) {cancelTransform();transform.detach();}
            release(node);
          }
          node=art.build(sample);
          nodes.set(sample.id,node);
          scene.add(node.object);
          node.modelKey=modelKey;
          if(sample.kind==="model")mountModel(node,sample);
        }
        node.material?.color.set(sample.color);
        if (node.object!==activeTransform?.object) {
          node.object.position.fromArray(sample.position);
          node.object.rotation.set(sample.rotation[0]*DEG,sample.rotation[1]*DEG,sample.rotation[2]*DEG);
          node.object.scale.fromArray(sample.scale);
        }
        node.pose?.(sample.gesture,time);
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
      modelStatus();schedule();
    },
    async waitForModels(){
      await Promise.all([...nodes.values()].flatMap(node=>node.ready?[node.ready]:[]));
      const status=modelStatus();
      if(status.loading||status.errors.length)throw Error(status.errors.join("；")||"模型尚未加载完成");
    },
    captureShot(pass:StoryDiagnosticPass="beauty"): string | null {
      if (mode!=="shot" || disposed || contextLost || !host.clientWidth || !host.clientHeight || [...nodes.values()].some(node=>node.modelState&&node.modelState!=="ready")) return null;
      // Read in the same turn as render; WebGL may discard its drawing buffer
      // after compositing. The editor still uses its usual rAF rendering.
      cancelAnimationFrame(pending);
      // Temporary diagnostic materials, never saved or assigned to the meshes.
      const oldMaterial=scene.overrideMaterial,oldBackground=scene.background;
      const debug=pass==="clay"?new THREE.MeshStandardMaterial({color:"#a6a6a6",roughness:.85,metalness:0}):
        pass==="wire"?new THREE.MeshBasicMaterial({color:"#ecece5",wireframe:true}):null;
      try{
        if(debug)scene.overrideMaterial=debug;
        if(pass==="wire")scene.background=new THREE.Color("#20262c");
        draw();
        const png=canvas.toDataURL("image/png");
        return renderer.getContext().isContextLost() || !png.startsWith("data:image/png;base64,") ? null : png;
      }finally{
        scene.overrideMaterial=oldMaterial;scene.background=oldBackground;debug?.dispose();
        if(debug)schedule();
      }
    },
    async capturePathTrace(profile:"still"|"film"="still",denoise=true) {
      if(disposed||contextLost||activeTransform)throw Error("请结束当前变换并确认三维视口可用。");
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
    getInspectionCamera():StoryInspectionCamera|null {
      if (contextLost || disposed || mode!=="editor") return null;
      const position=vector(inspection.position.x,inspection.position.y,inspection.position.z);
      const target=vector(orbit.target.x,orbit.target.y,orbit.target.z);
      if (![...position,...target].every(value=>Number.isFinite(value) && Math.abs(value)<=100)) return null;
      return {position,target,fov:inspection.fov};
    },
    dispose() {
      disposed=true;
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
      art.dispose();
      outline.dispose();
      key.shadow.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
