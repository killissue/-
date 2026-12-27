// One source of truth for the shot's opaque built-in geometry. The viewport
// and offline visibility raycast instantiate these exact meshes and sample
// the same deterministic actor pose. No collision proxy is used for visibility.
import * as THREE from "three";
import {sampleStageActionArt} from "./skeletal-motion/action-library.mjs";
import {resolveFace,type FaceValues} from "./skeletal-motion/facial-expression.ts";
import type {evaluateStoryStage} from "./story-stage.ts";
type Sample=ReturnType<typeof evaluateStoryStage>["objects"][number];
type Pose=(gesture: Sample["gesture"],time:number,face?:FaceValues)=>void;
export type StoryStageArtNode={object:THREE.Group;kind:Sample["kind"];material?:THREE.MeshStandardMaterial;pose?:Pose};
const OPEN_UP = new THREE.Vector3(0, 1, 0);

export function createStoryStageArt(scene: THREE.Scene, floorColor:string) {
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
    const head = new THREE.Group();head.name="forma-actor-head";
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
    // Optional expressive visor, on the exact same head/rig. Legacy actors are
    // visually unchanged until an author deliberately enables a facial track.
    const facePanel=new THREE.Group();facePanel.name="forma-expression";facePanel.visible=false;head.add(facePanel);
    function ink(material:THREE.Material){
      const part=new THREE.Mesh(sphere,material);part.castShadow=false;part.receiveShadow=false;facePanel.add(part);return part;
    }
    const eyes=[-1,1].map(side=>({side,eye:ink(faceInk),pupil:ink(facePupil),brow:ink(faceInk)}));
    const mouth=Array.from({length:16},()=>ink(faceInk));
    function applyFace(values?:FaceValues){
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

    return (gesture,time,values) => {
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
    };
  }

  function build(sample: Sample): StoryStageArtNode {
    const object = new THREE.Group();
    object.userData.storyId = sample.id;
    if(sample.kind==="model")return {object,kind:"model"};
    const material = new THREE.MeshStandardMaterial({ color: sample.color, roughness: sample.kind === "actor" ? .74 : .67 });
    const pose = sample.kind === "actor" ? buildActor(object,material) : undefined;
    if (sample.kind !== "actor") mesh(shapes[sample.kind], material,object).position.y = .5;
    return { object, kind:sample.kind, material, pose };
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
      for (const material of [dark,joint,visor,mark,faceInk,facePupil,floorMat]) material.dispose();
    },
  };
}
