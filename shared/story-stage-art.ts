// One source of truth for the shot's opaque built-in geometry. The viewport
// and offline visibility raycast instantiate these exact meshes and sample
// the same deterministic actor pose. No collision proxy is used for visibility.
import * as THREE from "three";
import {sampleStageActionArt} from "./skeletal-motion/action-library.mjs";
import {createLineFace} from "./line-stroke-art.ts";
import {createCelMaterialBank} from "./story-cel-material.ts";
import {skullPoint} from "./skeletal-motion/line-expression.ts";
import {neutralFace,resolveFace,type FaceValues} from "./skeletal-motion/facial-expression.ts";
import type {evaluateStoryStage} from "./story-stage.ts";
type Sample=ReturnType<typeof evaluateStoryStage>["objects"][number];
type Pose=(gesture: Sample["gesture"],time:number,face?:FaceValues)=>void;
export type StoryStageArtNode={object:THREE.Group;kind:Sample["kind"];material?:THREE.MeshStandardMaterial|THREE.MeshBasicMaterial|THREE.MeshToonMaterial;pose?:Pose;dispose?:()=>void};
const OPEN_UP = new THREE.Vector3(0, 1, 0);

export function createStoryStageArt(scene: THREE.Scene, floorColor:string) {
  const cel=createCelMaterialBank();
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
  const faceInk = new THREE.MeshBasicMaterial({color:"#d9f7f5"});
  const facePupil = new THREE.MeshBasicMaterial({color:"#1a4a55"});
  const floorMat = new THREE.MeshStandardMaterial({ color: floorColor, roughness: .98 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.userData.storyId = "$floor";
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

  function buildActor(root: THREE.Group, suit: THREE.MeshStandardMaterial|THREE.MeshBasicMaterial|THREE.MeshToonMaterial,look?:Sample["actorLook"]): {pose:Pose;dispose?:()=>void} {
    // Opt-in K4/K6/K26-inspired flat fill plus real 3D outline. Duplicate
    // back faces are geometrical silhouettes, not a screen-space composite.
    const lineInk=look?new THREE.MeshBasicMaterial({color:look.ink,toneMapped:look.surface!=="storybook"}):null;
    const shellMaterial=look?new THREE.MeshBasicMaterial({color:look.ink,side:THREE.BackSide,toneMapped:look.surface!=="storybook"}):null;
    const layered=look?.surface==="cel",cat=look?.character==="cat",storybook=look?.surface==="storybook";
    const storyMaterial=(c:string,role:"plain"|"fur"|"fabric"="plain")=>cel.storybookMaterial(c,role);
    const pants=storybook?storyMaterial("#67564b","fabric"):null;
    const shoes=storybook?storyMaterial("#493b32"):null;
    const paper=look?(storybook?storyMaterial("#f5e4bd"):layered?cel.material("#fff1d5"):new THREE.MeshBasicMaterial({color:"#fff2d9"})):null;
    const pale=look?(storybook?storyMaterial(cat?"#e4ad74":"#dfbc97"):layered?cel.material(cat?"#edb77b":"#d9d3c9"):new THREE.MeshBasicMaterial({color:cat?"#e5b27c":"#d9d3c9"})):null;
    const fur=cat?(storybook?storyMaterial("#ffffff","fur"):layered?cel.material("#ffffff","fur"):new THREE.MeshBasicMaterial({color:"#e6b378"})):null;
    const pink=cat?(storybook?storyMaterial("#d48b77"):layered?cel.material("#d88b84"):new THREE.MeshBasicMaterial({color:"#d88b84"})):null;
    const catGeometries:THREE.BufferGeometry[]=[];
    let tail:THREE.Group|null=null;
    const outlineParts:{part:THREE.Mesh;outline:THREE.Mesh;size:THREE.Vector3}[]=[];
    function solid(geometry:THREE.BufferGeometry,material:THREE.Material,group:THREE.Object3D){
      const part=mesh(geometry,material,group);
      if(shellMaterial){const shell=new THREE.Mesh(geometry,shellMaterial);shell.name="forma-ink-silhouette";shell.castShadow=false;shell.receiveShadow=false;part.add(shell);if(!geometry.boundingBox)geometry.computeBoundingBox();outlineParts.push({part,outline:shell,size:geometry.boundingBox!.getSize(new THREE.Vector3())});}
      return part;
    }
    function updateOutlines(){if(!look)return;for(const {part,outline,size} of outlineParts){
      outline.scale.set(1+2*look.stroke/Math.max(.015,size.x*part.scale.x),1+2*look.stroke/Math.max(.015,size.y*part.scale.y),1+2*look.stroke/Math.max(.015,size.z*part.scale.z));}}

    const upper = new THREE.Group();
    root.add(upper);
    // Capsules sit on their normalized Y axis, with rounded ends on shoulders and elbows.
    const body = solid(capsule, suit, upper);
    body.position.set(0, 1.215, 0);
    body.scale.set(storybook?.455:.42, .28, .27);
    const waist = solid(sphere, pants??pale??dark, upper);
    waist.position.set(0, .966, 0);
    waist.scale.set(.322, .195, .217);
    const neck = solid(shapes.cylinder, storybook?paper!:paper??joint, upper);
    neck.position.set(0, 1.478, 0);
    neck.scale.set(.109, .143, .109);
    const head = new THREE.Group();head.name="forma-actor-head";
    head.position.set(0, 1.605, .022);
    upper.add(head);
    if(storybook){head.scale.set(1.55,1.39,1.30);head.position.y+=.045;}
    const skull = solid(sphere, fur??paper??joint, head);
    skull.scale.set(.25, .307, .238);
    const face = mesh(sphere, visor, head);
    face.position.set(0, .012, .093);
    face.scale.set(.193, .138, .101);
    const cue = mesh(sphere, mark, head);
    cue.position.set(-.043, .027, .142);
    cue.scale.set(.043, .013, .012);
    const lineFace=look&&lineInk?createLineFace(lineInk,sphere,look.stroke):null;
    if(lineFace){lineFace.apply(neutralFace());head.add(lineFace.group);face.visible=false;cue.visible=false;}
    if(cat&&fur&&pink&&lineInk){
      // Ears, nose, whiskers and a tail are original small meshes on the
      // existing rig. No extra facial controls or duplicate skeleton.
      const ears=new THREE.BufferGeometry();
      ears.setAttribute("position",new THREE.Float32BufferAttribute([-.052,-.044,.025,.052,-.044,.025,0,.103,.025,-.052,-.044,-.025,.052,-.044,-.025,0,.103,-.025],3));
      ears.setAttribute("uv",new THREE.Float32BufferAttribute([0,0,1,0,.5,1,0,0,1,0,.5,1],2));
      ears.setIndex([0,1,2,5,4,3,0,3,4,0,4,1,1,4,5,1,5,2,2,5,3,2,3,0]);ears.computeVertexNormals();catGeometries.push(ears);
      const inner=new THREE.BufferGeometry();inner.setAttribute("position",new THREE.Float32BufferAttribute([-.036,-.032,.027,.036,-.032,.027,0,.077,.027],3));inner.computeVertexNormals();catGeometries.push(inner);
      for(const side of [-1,1]){const ear=solid(ears,fur,head);ear.position.set(side*.081,.137,-.006);ear.rotation.z=-side*.19;mesh(inner,pink,ear).castShadow=false;}
      if(storybook){
        for(const side of [-1,1]){
          const blush=mesh(sphere,pink,head);blush.position.set(side*.083,-.032,.080);blush.scale.set(.044,.025,.014);blush.rotation.y=side*.62;
        }
      }
      const noseG=new THREE.CircleGeometry(1,3);catGeometries.push(noseG);
      const nose=new THREE.Mesh(noseG,lineInk);nose.position.fromArray(skullPoint(0,-.006,.004));nose.scale.set(.013,.009,1);nose.rotation.z=Math.PI;head.add(nose);
      for(const side of [-1,1])for(let i=0;i<3;i++){
        const curve=new THREE.CatmullRomCurve3([new THREE.Vector3().fromArray(skullPoint(side*.049,-.026+i*.010,.004)),
          new THREE.Vector3(side*.096,-.031+i*.017,.089),new THREE.Vector3(side*.149,-.044+i*.024,.067)]);
        const g=new THREE.TubeGeometry(curve,13,.0016,5,false);catGeometries.push(g);const whisker=new THREE.Mesh(g,lineInk);head.add(whisker);
      }
      tail=new THREE.Group();tail.name="forma-cat-tail";tail.position.set(0,.96,-.11);root.add(tail);
      const tailCurve=new THREE.CatmullRomCurve3([new THREE.Vector3(0,0,0),new THREE.Vector3(.01,.02,-.19),new THREE.Vector3(.05,.12,-.37),new THREE.Vector3(.11,.32,-.45),new THREE.Vector3(.17,.37,-.42)]);
      const tailGeo=new THREE.TubeGeometry(tailCurve,24,.034,10,false);catGeometries.push(tailGeo);solid(tailGeo,fur,tail);
      const tip=mesh(sphere,fur,tail);tip.position.set(.17,.37,-.42);tip.scale.set(.07,.07,.07);
      // Interior shirt details, visible even in a flat orthographic shot.
      for(const y of [1.24,1.13]){const button=mesh(sphere,paper!,upper);button.position.set(0,y,.139);button.scale.set(.028,.028,.012);}
      const pocket=mesh(shapes.box,storybook?suit:paper!,upper);pocket.position.set(.09,1.18,.123);pocket.scale.set(.086,.079,.012);pocket.rotation.y=.32;
    }


    if(storybook&&lineInk&&paper){
      // Fold and collar strokes are surface-attached 3D decorations, not
      // camera-space lines. Changes of viewpoint occlude them naturally.
      function stroke(points:number[][],thickness=.0027,parent:THREE.Object3D=upper){
        const g=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(v=>new THREE.Vector3(v[0],v[1],v[2]))),12,thickness,5,false);catGeometries.push(g);
        mesh(g,lineInk!,parent).castShadow=false;
      }
      stroke([[-.098,1.34,.118],[-.052,1.296,.137],[0,1.315,.142],[.063,1.304,.137],[.111,1.35,.114]]);
      stroke([[.065,1.25,.14],[.13,1.25,.12],[.127,1.19,.128],[.101,1.167,.137],[.066,1.193,.139],[.065,1.25,.14]],.002);
      stroke([[-.16,1.08,.103],[-.133,1.055,.118],[-.105,1.048,.128]],.002);
      for(const side of [-1,1]){
        const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute([0,1.36,.139,side*.077,1.406,.109,side*.104,1.355,.125],3));g.computeVertexNormals();catGeometries.push(g);
        const collar=new THREE.Mesh(g,paper);collar.material.side=THREE.DoubleSide;upper.add(collar);
      }
    }
    // Optional expressive visor, on the exact same head/rig. Legacy actors are
    // visually unchanged until an author deliberately enables a facial track.
    const facePanel=new THREE.Group();facePanel.name="forma-expression";facePanel.visible=false;head.add(facePanel);
    function ink(material:THREE.Material){
      const part=new THREE.Mesh(sphere,material);part.castShadow=false;part.receiveShadow=false;facePanel.add(part);return part;
    }
    const eyes=[-1,1].map(side=>({side,eye:ink(faceInk),pupil:ink(facePupil),brow:ink(faceInk)}));
    const mouth=Array.from({length:16},()=>ink(faceInk));
    function applyFace(values?:FaceValues){
      if(lineFace){facePanel.visible=false;cue.visible=false;lineFace.apply(values??neutralFace());return;}
      facePanel.visible=!!values;cue.visible=!values;if(!values)return;
      const f=resolveFace(values);
      for(const {side,eye,pupil,brow} of eyes){
        const open=side<0?f.rightOpen:f.leftOpen;
        const x=side*.041,y=.026;
        eye.position.set(x,y,.146);eye.scale.set(.032,Math.max(.0023,.025*open),.005);
        pupil.visible=open>.24;pupil.position.set(x-.007*f.gazeX,y+.004*f.gazeY*Math.min(1,open),.15);
        pupil.scale.set(.012,Math.max(.003,.014*Math.min(1,open)),.003);
        brow.position.set(x,.052+.011*f.browHeight,.139);brow.scale.set(.035,.005,.004);
        brow.rotation.z=-side*(.38*f.innerBrow+.12*values.browRaise);
      }
      const width=.032*(1-.40*f.pucker);
      for(const [i,part] of mouth.entries()){
        if(f.jaw>.14){
          const a=i/16*Math.PI*2,x=width*Math.cos(a),y=-.029+(.003+.015*f.jaw)*Math.sin(a)+f.smile*.006*(Math.cos(a)**2-.5);
          part.visible=true;part.position.set(x,y,.138);part.scale.set(.006,.0055,.003);
        }else{
          part.visible=i<12;const u=i/11*2-1;
          part.position.set(width*u,-.028+.013*f.smile*(u*u-.55),.139);
          part.scale.set(.007,.006,.003);
        }
      }
    }


    const arms = [-1, 1].map(side => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * .207, 1.373, 0);
      upper.add(shoulder);
      const ball = storybook?mesh(sphere,suit,shoulder):solid(sphere, suit, shoulder);
      ball.scale.set(.157, .156, .149);
      const bicep = solid(capsule, suit, shoulder);
      bicep.position.y = -.127;
      bicep.scale.set(.126, .115, .135);
      const elbow = new THREE.Group();
      elbow.position.y = -.273;
      shoulder.add(elbow);
      const forearm = solid(capsule, pale??dark, elbow);
      forearm.position.y = -.094;
      forearm.scale.set(.102, .106, .106);
      const hand = solid(sphere, paper??joint, elbow);
      hand.position.y = -.224;
      hand.scale.set(.096, .133, .081);
      if(storybook){const cuff=solid(shapes.cylinder,suit,elbow);cuff.position.y=-.009;cuff.scale.set(.124,.051,.124);}

      return { shoulder, elbow };
    });
    const legs = [-1, 1].map(side => {
      const thigh = solid(capsule, pants??suit, root);
      const shin = solid(capsule, pants??pale??dark, root);
      const foot = solid(capsule, shoes??pale??dark, root);
      const knee = storybook?mesh(sphere,pants!,root):solid(sphere, paper??joint, root);
      knee.scale.set(storybook?.147:.119, .115, storybook?.14:.12);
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

    const pose:Pose=(gesture,time,values) => {
      applyFace(values);
      const pose=sampleStageActionArt(gesture,time);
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
      if(tail)tail.rotation.y=.38*Math.sin(time*2.2)+.12;
      updateOutlines();
    };
    return {pose,dispose:()=>{lineFace?.dispose();lineInk?.dispose();paper?.dispose();pale?.dispose();fur?.dispose();pink?.dispose();pants?.dispose();shoes?.dispose();shellMaterial?.dispose();catGeometries.forEach(g=>g.dispose());}};
  }

  function build(sample: Sample): StoryStageArtNode {
    const object = new THREE.Group();
    object.userData.storyId = sample.id;
    if(sample.kind==="model")return {object,kind:"model"};
    const material=sample.surfaceProfile?.kind==="storybook"?cel.storybookMaterial(sample.color,sample.surfaceProfile.role):sample.surfaceProfile?cel.material(sample.color,sample.surfaceProfile.role):sample.actorLook?.surface==="storybook"?cel.storybookMaterial(sample.color,"fabric"):sample.actorLook?.surface==="cel"?cel.material(sample.color,"fabric"):sample.actorLook?new THREE.MeshBasicMaterial({color:sample.color}):new THREE.MeshStandardMaterial({color:sample.color,roughness:sample.kind==="actor"?.74:.67});
    const actor=sample.kind==="actor"?buildActor(object,material,sample.actorLook):undefined;
    if(sample.kind!=="actor")mesh(shapes[sample.kind],material,object).position.y=.5;
    return {object,kind:sample.kind,material,pose:actor?.pose,dispose:actor?.dispose};
  }

  return {
    floor, grid, build,
    setFloorColor(color: string) { floorMat.color.set(color); },
    dispose() {
      for (const geometry of Object.values(shapes)) geometry.dispose();
      floor.geometry.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      capsule.dispose();
      cel.dispose();
      for (const material of [dark,joint,visor,mark,faceInk,facePupil,floorMat]) material.dispose();
    },
  };
}
