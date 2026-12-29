// One source of truth for the shot's opaque built-in geometry. The viewport
// and offline visibility raycast instantiate these exact meshes and sample
// the same deterministic actor pose. No collision proxy is used for visibility.
import * as THREE from "three";
import {sampleStageActionArt} from "./skeletal-motion/action-library.mjs";
import {createLineFace} from "./line-stroke-art.ts";
import {createCelMaterialBank} from "./story-cel-material.ts";
import {storybookPersonas} from "./storybook-persona.ts";
import {createStorybookGarment,storybookHair,storybookCoat} from "./storybook-garment.ts";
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
    const persona=look?.persona?storybookPersonas[look.persona]:undefined;
    const storyMaterial=(c:string,role:"plain"|"fur"|"fabric"="plain")=>persona?cel.storybookCelMaterial(c,role):cel.storybookMaterial(c,role);
    const pants=storybook?storyMaterial(persona?.pants??"#67564b","fabric"):null;
    const shoes=storybook?storyMaterial(persona?.shoe??"#493b32"):null;
    const paper=look?(storybook?storyMaterial(persona?.skin??"#f5e4bd"):layered?cel.material("#fff1d5"):new THREE.MeshBasicMaterial({color:"#fff2d9"})):null;
    const pale=look?(storybook?storyMaterial(persona?.skin??(cat?"#e4ad74":"#dfbc97")):layered?cel.material(cat?"#edb77b":"#d9d3c9"):new THREE.MeshBasicMaterial({color:cat?"#e5b27c":"#d9d3c9"})):null;
    const fur=cat?(storybook?storyMaterial("#ffffff","fur"):layered?cel.material("#ffffff","fur"):new THREE.MeshBasicMaterial({color:"#e6b378"})):null;
    const pink=cat?(storybook?storyMaterial("#d48b77"):layered?cel.material("#d88b84"):new THREE.MeshBasicMaterial({color:"#d88b84"})):null;
    const catGeometries:THREE.BufferGeometry[]=[];
    const personaMaterials:THREE.Material[]=[];
    const personaGarments:ReturnType<typeof createStorybookGarment>[]=[];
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
    const coatGeo=persona?storybookCoat(persona.torso[0],persona.accessory):undefined;
    if(coatGeo)catGeometries.push(coatGeo);
    const body = solid(coatGeo??capsule, suit, upper);
    body.position.set(0, persona?1.175:1.215, 0);
    if(persona)body.scale.set(1,1,persona.torso[2]/persona.torso[0]);else body.scale.set(storybook?.455:.42,.28,.27);
    const waist = solid(sphere, pants??pale??dark, upper);
    waist.position.set(0, .966, 0);
    waist.scale.set(persona?persona.torso[0]*.78:.322, .195, persona?persona.torso[2]*.86:.217);
    if(persona)waist.visible=false;
    const neck = solid(shapes.cylinder, storybook?paper!:paper??joint, upper);
    neck.position.set(0, 1.478, 0);
    neck.scale.set(.109, .143, .109);
    const head = new THREE.Group();head.name="forma-actor-head";
    head.position.set(0, 1.605, .022);
    upper.add(head);
    if(storybook){head.scale.set(...(persona?.head??[1.55,1.39,1.30]));head.position.y+=persona&&persona.head[1]>1.55?.07:.045;}
    const skull = solid(sphere, fur??paper??joint, head);
    skull.scale.set(.25, .307, .238);
    const face = mesh(sphere, visor, head);
    face.position.set(0, .012, .093);
    face.scale.set(.193, .138, .101);
    const cue = mesh(sphere, mark, head);
    cue.position.set(-.043, .027, .142);
    cue.scale.set(.043, .013, .012);
    const lineFace=look&&lineInk?createLineFace(lineInk,sphere,look.stroke*(persona?.83:1),persona?{mouthY:persona.face.mouthY,mouthWidth:persona.face.mouthWidth,eyeWhite:true,mouthInterior:true}:undefined):null;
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


    if(storybook&&lineInk&&paper&&!persona){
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
    if(persona&&lineInk&&paper&&shellMaterial){
      const hair=storyMaterial(persona.hair),cheek=storyMaterial(persona.cheek),accent=storyMaterial(persona.accent,"fabric");
      personaMaterials.push(hair,cheek,accent);
      function stroke(parent:THREE.Object3D,points:number[][],r=.0028,m:THREE.Material=lineInk!){
       const g=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(p[0],p[1],p[2]))),18,r,6,false);catGeometries.push(g);return mesh(g,m,parent);
      }
      const hairGeom=storybookHair(persona.hairStyle);catGeometries.push(hairGeom);
      // Both sides of a curved scalp are safe at the rim; the actual skin
      // continues to occlude the expression on the rear view.
      hair.side=THREE.DoubleSide;const h=mesh(hairGeom,hair,head);h.name="forma-persona-hair";
      for(const side of [-1,1]){
       const ear=solid(sphere,paper,head);ear.position.set(side*.122,-.012,-.012);ear.scale.set(.047,.069,.046);ear.rotation.z=-side*.14;
       const inner=mesh(sphere,cheek,head);inner.position.set(side*.131,-.012,.012);inner.scale.set(.017,.033,.008);
       const blush=mesh(sphere,cheek,head);blush.position.fromArray(skullPoint(side*.077,-.027,.002));blush.scale.set(.034,.019,.005);blush.rotation.y=side*.57;
      }
      const nosePaint=storyMaterial("#"+new THREE.Color(persona.skin).lerp(new THREE.Color(persona.cheek),.24).getHexString());personaMaterials.push(nosePaint);
      const nose=solid(sphere,nosePaint,head);nose.position.set(.002,persona.face.noseY,.128);nose.scale.set(persona.hairStyle==="elder"?.051:.041,persona.hairStyle==="elder"?.041:.035,.034);nose.rotation.z=-.12;
      if(persona.hairStyle==="part"){
       for(const [x,y,z,rx,ry,rz] of [[-.061,.103,.042,.111,.078,.082],[.039,.125,.022,.123,.067,.077]] as const){
        const tuft=mesh(sphere,hair,head);tuft.position.set(x,y,z);tuft.scale.set(rx,ry,rz);tuft.rotation.z=-.38;
       }
      }else if(persona.hairStyle==="cap"){
       const cap=solid(sphere,accent,head);cap.position.set(0,.131,-.009);cap.scale.set(.283,.112,.259);cap.rotation.z=.04;
       const visor=solid(sphere,accent,head);visor.position.set(.008,.096,.093);visor.scale.set(.241,.022,.176);
      }else if(persona.hairStyle==="elder"){
       for(const side of [-1,1]){
        const tuft=mesh(sphere,hair,head);tuft.position.set(side*.108,.035,-.011);tuft.scale.set(.065,.132,.135);
        // Temple and wire glasses follow the true ellipsoid.
        const c=side*.043,r=.033;
        stroke(head,Array.from({length:25},(_,i)=>{const a=i/24*Math.PI*2;return [...skullPoint(c+r*Math.cos(a),.021+r*.75*Math.sin(a),.007)];}),.0021);
        stroke(head,[[side*.111,.022,.049],[side*.117,.025,.005],[side*.127,.014,-.018]],.0019);
        for(let n=0;n<2;n++)stroke(head,[[side*.07,-.057-n*.012,.080],[side*.087,-.053-n*.012,.071]],.0014,cheek);
       }
       stroke(head,[[...skullPoint(-.011,.026,.007)],[...skullPoint(0,.031,.007)],[...skullPoint(.011,.026,.007)]],.002);
      }else{
       for(const side of [-1,1]){
        const lock=mesh(sphere,hair,head);lock.position.set(side*.112,-.037,-.015);lock.scale.set(.084,.19,.134);lock.rotation.z=side*.09;
       }
      }
      // Archetype-specific clothing. Fill and line are physically on the coat.
      const z=persona.torso[2]*.5+.007;
      if(persona.accessory==="scarf"){
       // Folded collar goes all the way around the neck. The two overlapping
       // cloth bands have an elliptical section, not a decoration on the chest.
       const scarf=new THREE.Group();scarf.name="forma-moss-short-scarf";upper.add(scarf);
       const weave=storyMaterial("#bb904e","fabric");personaMaterials.push(weave);
       // Conform to the actual shoulder profile rather than letting an
       // independent torus cut through the coat at side and rear views.
       const profile=new Map<number,number>(),positions=coatGeo!.getAttribute("position");
       for(let i=0;i<positions.count;i++){
        const y=positions.getY(i)+1.175,r=Math.hypot(positions.getX(i),positions.getZ(i));
        profile.set(y,Math.max(profile.get(y)??0,r));
       }
       const samples=[...profile].sort((a,b)=>a[0]-b[0]);
       const coatRadius=(y:number)=>{
        if(y>=1.475)return .062;
        for(let i=1;i<samples.length;i++){const [b,rb]=samples[i]!,[a,ra]=samples[i-1]!;if(y<=b&&b>a)return THREE.MathUtils.lerp(ra,rb,Math.max(0,(y-a)/(b-a)));}
        return .062;
       };
       for(const [low,high,mat] of [[1.427,1.453,weave],[1.448,1.478,accent]] as const){
        const points=Array.from({length:17},(_,i)=>{
         const t=i/16,y=low+(high-low)*t,r=coatRadius(y)+.010+.011*Math.sin(Math.PI*t);
         return new THREE.Vector2(r,y);
        });
        const g=new THREE.LatheGeometry(points,64),attr=g.getAttribute("position");
        for(let i=0;i<attr.count;i++){
         const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i),a=Math.atan2(x,z),r=Math.hypot(x,z);
         const dy=.0035*Math.sin(a+(mat===accent?.9:-.7))+.0012*Math.sin(2*a+.3);
         const q=(r+coatRadius(y+dy)-coatRadius(y)+.0015*Math.cos(3*a))/r;
         attr.setXYZ(i,x*q,y+dy,z*q);
        }
        g.computeVertexNormals();catGeometries.push(g);
        const band=mesh(g,mat,scarf);band.name="scarf-wrap";band.scale.z=persona.torso[2]/persona.torso[0]+.035;
       }
       // Two curved, finite-thickness woven ends emerge underneath the front
       // overlap. Their cross sections are almost rectangular, with soft folds
       // and flat hems (not an ellipsoid or a dangling leaf).
       function ribbon(name:string,rows:readonly (readonly [number,number,number,number])[],mat:THREE.Material){
        const curve=new THREE.CatmullRomCurve3(rows.map(([x,y,z])=>new THREE.Vector3(x,y,z)));
        const rings=25,sides=16,positions:number[]=[],uv:number[]=[],idx:number[]=[];
        for(let i=0;i<rings;i++){
         const t=i/(rings-1),c=curve.getPoint(t),r=t*(rows.length-1),k=Math.min(rows.length-2,Math.floor(r)),f=r-k,w=THREE.MathUtils.lerp(rows[k]![3],rows[k+1]![3],f);
         for(let j=0;j<sides;j++){
          const a=j/sides*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a),u=Math.sign(ca)*Math.abs(ca)**.42,v=Math.sign(sa)*Math.abs(sa)**.42;
          positions.push(c.x+w*.5*u,c.y+.006*u*t,c.z+.006*v+.0035*Math.cos(u*3.8+t*1.6));uv.push((u+1)*.5,t);
         }
        }
        for(let i=0;i<rings-1;i++)for(let j=0;j<sides;j++){const a=i*sides+j,b=i*sides+(j+1)%sides,c=a+sides,d=b+sides;idx.push(a,b,c,b,d,c);}
        for(let j=1;j<sides-1;j++){idx.push(0,j+1,j);const o=(rings-1)*sides;idx.push(o,o+j,o+j+1);}
        const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();catGeometries.push(g);
        const part=mesh(g,mat,scarf);part.name=name;
        // Hem edges and two lengthwise creases, matched to the cloth surface.
        const last=rows.at(-1)!;
        stroke(scarf,Array.from({length:9},(_,i)=>{const u=i/8*2-1;return [last[0]+last[3]*.5*u,last[1]+.006*u+.006,last[2]+.007+.0035*Math.cos(u*3.8+1.6)];}),.0013,weave);
        for(const u of [-.72,.46]){
         const points=rows.map(([x,y,z,w],i)=>[x+w*.5*u,y+.006*u*i/(rows.length-1),z+.007+.0035*Math.cos(u*3.8+i/(rows.length-1)*1.6)]);
         stroke(scarf,points,.0012,weave);
        }
       }
       ribbon("scarf-short-end",[[.006,1.435,.130,.071],[-.032,1.381,.141,.075],[-.055,1.328,.137,.078]],weave);
       ribbon("scarf-long-end",[[.037,1.436,.139,.071],[.065,1.377,.151,.079],[.069,1.315,.142,.082],[.058,1.265,.133,.077]],accent);
       ribbon("scarf-fold-knot",[[.024,1.449,.137,.069],[.026,1.435,.155,.057],[.032,1.414,.151,.068]],accent);
      }else if(persona.accessory==="pocket"){
       const pocket=solid(shapes.box,accent,upper);pocket.position.set(.107,1.21,z*.96);pocket.scale.set(.10,.095,.013);pocket.rotation.y=.36;
       for(const x of [-.102,.102])stroke(upper,[[x,1.08,z*.64],[x*1.37,1.14,z*.66]],.002);
      }else if(persona.accessory==="glasses"){
       for(const side of [-1,1])stroke(upper,[[side*.08,1.43,z*.55],[side*.125,1.32,z*.87],[side*.045,1.20,z]],.0032,accent);
      }else{
       for(const side of [-1,1])stroke(upper,[[side*.13,1.405,z*.55],[side*.112,1.28,z*.91],[side*.102,1.09,z*.83]],.016,accent);
      }
      // Individual model details. Keep the same skeleton, coat volume and pose;
      // new parts sit on the actual head and garment, and rotate with them.
      const detailColor=storyMaterial(persona.shoe,"fabric"),detailTrim=storyMaterial(persona.accent,"fabric");
      personaMaterials.push(detailColor,detailTrim);
      if(persona.id==="moss"){
       // Bookshop youth: scarf folds and two small patch pockets.
       for(const side of [-1,1]){const pocket=solid(shapes.box,detailColor,upper);pocket.position.set(side*.092,1.125,z*.80);pocket.scale.set(.080,.079,.012);pocket.rotation.y=side*.31;
        stroke(upper,[[side*.049,1.158,z*.86],[side*.132,1.157,z*.78]],.0018,detailTrim);}
       stroke(upper,[[0,1.265,.111],[0,1.19,.105],[0,1.095,.115]],.0022);
      }else if(persona.id==="amber"){
       // Gardener: rolled cloth cap, defined pockets and utility belt, without turning every character into the fable's farmer.
       const brim=solid(sphere,detailColor,head);brim.position.set(0,.104,.063);brim.scale.set(.246,.027,.177);
       for(const side of [-1,1]){const welt=solid(shapes.box,detailColor,upper);welt.position.set(side*.12,1.146,z*.94);welt.scale.set(.105,.070,.016);welt.rotation.y=side*.26;
        const cuff=mesh(shapes.box,detailTrim,upper);cuff.position.set(side*.12,1.177,z*.98);cuff.scale.set(.114,.023,.013);cuff.rotation.y=side*.26;
        stroke(head,[[side*.04,-.047,.129],[side*.058,-.050,.119]],.0018,hair);}
       const belt=solid(shapes.cylinder,detailColor,upper);belt.position.set(0,1.015,0);belt.scale.set(.427,.060,.285);const buckle=solid(shapes.box,detailTrim,upper);buckle.position.set(0,1.015,z*.84);buckle.scale.set(.056,.043,.020);
      }else if(persona.id==="slate"){
       // Clockmaker: modest moustache above the lower mouth, waistcoat seams and a pocket watch.
       for(const side of [-1,1]){stroke(head,[[side*.010,-.039,.125],[side*.029,-.045,.121],[side*.049,-.040,.115]],.0033,hair);
        stroke(upper,[[side*.11,1.405,z*.55],[side*.145,1.30,z*.84],[side*.045,1.24,z]],.0055,detailTrim);}
       const pocket=solid(shapes.box,detailColor,upper);pocket.position.set(.095,1.168,z*.91);pocket.scale.set(.082,.065,.012);pocket.rotation.y=.2;
       const watch=solid(sphere,detailTrim,upper);watch.position.set(.093,1.183,z+.007);watch.scale.set(.035,.038,.016);
       stroke(upper,[[.012,1.24,z],[.037,1.18,z+.009],[.093,1.185,z+.008]],.0024,detailTrim);
      }else if(persona.id==="coral"){
       // Traveler: actual small side pouch and strap anchors; original bob and red coat remain.
       const bag=solid(shapes.box,detailColor,upper);bag.position.set(.20,1.110,.024);bag.scale.set(.14,.153,.105);bag.rotation.z=.06;
       const flap=solid(shapes.box,detailTrim,upper);flap.position.set(.20,1.164,.080);flap.scale.set(.148,.045,.025);flap.rotation.z=.06;
       for(const side of [-1,1]){const clip=solid(shapes.box,detailTrim,upper);clip.position.set(side*.111,1.112,z+.003);clip.scale.set(.031,.042,.013);}
       stroke(upper,[[.15,1.388,-.026],[.18,1.275,.03],[.20,1.16,.056]],.009,detailColor);
      }
      for(const y of (persona.id==="moss"?[1.17,1.06]:[1.28,1.17,1.06])){
        const b=mesh(sphere,accent,upper);b.position.set(0,y,persona.id==="moss"?(y===1.17?.111:.117):z*(y===1.06?.86:1));b.scale.set(.023,.023,.013);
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
      if(storybook&&!persona){const cuff=solid(shapes.cylinder,suit,elbow);cuff.position.y=-.009;cuff.scale.set(.124,.051,.124);}

      let garment:ReturnType<typeof createStorybookGarment>|undefined;
      if(persona&&shellMaterial){ball.visible=bicep.visible=forearm.visible=false;
       hand.scale.set(.101,.122,.088);
       const cuff=solid(shapes.cylinder,storyMaterial(persona.accent,"fabric"),elbow);cuff.position.y=-.172;cuff.scale.set(.128,.035,.128);
       const thumb=mesh(sphere,paper!,elbow);thumb.position.set(-side*.033,-.204,.023);thumb.scale.set(.036,.066,.039);
       if(lineInk)for(let f=0;f<2;f++){const x=(f-.5)*.024;
        const g=new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(x,-.273,.025),new THREE.Vector3(x,-.261,.039),new THREE.Vector3(x,-.244,.043)]),7,.0017,5,false);catGeometries.push(g);mesh(g,lineInk,elbow);}

       garment=createStorybookGarment(suit,shellMaterial,.081*persona.limb,look!.stroke*.88);upper.add(garment.group);personaGarments.push(garment);
      }
      return { shoulder, elbow, garment };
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
      let garment:ReturnType<typeof createStorybookGarment>|undefined;
      if(persona&&shellMaterial&&pants){thigh.visible=shin.visible=knee.visible=false;
       foot.scale.set(.169,.158,.110);
       garment=createStorybookGarment(pants,shellMaterial,.090*persona.limb,look!.stroke*.88);root.add(garment.group);personaGarments.push(garment);
      }
      return { side, thigh, shin, knee, foot, garment };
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
        const {shoulder,elbow,garment:armGarment}=arms[i]!;
        shoulder.quaternion.copy(upper);
        elbow.quaternion.copy(lower);
        if(armGarment){
          const start=shoulder.position.clone(),mid=start.clone().add(new THREE.Vector3(0,-.273,0).applyQuaternion(upper));
          const end=mid.clone().add(new THREE.Vector3(0,-.194,0).applyQuaternion(lower).applyQuaternion(upper));armGarment.update(start.clone().add(new THREE.Vector3(-Math.sign(start.x)*.053,.015,0)),mid,end);
        }
        const {thigh,knee,shin,foot,garment:legGarment}=legs[i]!;
        if(legGarment)legGarment.update(leg.from.clone().add(new THREE.Vector3(0,.018,0)),leg.joint,leg.end.clone().add(new THREE.Vector3(0,-.027,0)));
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
    return {pose,dispose:()=>{lineFace?.dispose();lineInk?.dispose();paper?.dispose();pale?.dispose();fur?.dispose();pink?.dispose();pants?.dispose();shoes?.dispose();shellMaterial?.dispose();catGeometries.forEach(g=>g.dispose());personaMaterials.forEach(m=>m.dispose());personaGarments.forEach(g=>g.dispose());}};
  }

  function build(sample: Sample): StoryStageArtNode {
    const object = new THREE.Group();
    object.userData.storyId = sample.id;
    if(sample.kind==="model")return {object,kind:"model"};
    const material=sample.surfaceProfile?.kind==="storybook"?cel.storybookMaterial(sample.color,sample.surfaceProfile.role):sample.surfaceProfile?cel.material(sample.color,sample.surfaceProfile.role):sample.actorLook?.surface==="storybook"?(sample.actorLook.persona?cel.storybookCelMaterial(sample.color,"fabric"):cel.storybookMaterial(sample.color,"fabric")):sample.actorLook?.surface==="cel"?cel.material(sample.color,"fabric"):sample.actorLook?new THREE.MeshBasicMaterial({color:sample.color}):new THREE.MeshStandardMaterial({color:sample.color,roughness:sample.kind==="actor"?.74:.67});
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
