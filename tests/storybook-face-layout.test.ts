import {test,expect} from "bun:test";
import * as THREE from "three";
import {lineExpression} from "../shared/skeletal-motion/line-expression.ts";
import {createLineFace} from "../shared/line-stroke-art.ts";
import {facePreset,neutralFace} from "../shared/skeletal-motion/facial-expression.ts";
import {storybookPersonas} from "../shared/storybook-persona.ts";
test("persona mouth position is distinct and lower without moving eyes or brows",()=>{
 const face=neutralFace(),original=lineExpression(face);
 for(const p of Object.values(storybookPersonas)){const x=lineExpression(face,p.face);
  const mean=(q:typeof x,id:string)=>q.curves.find(c=>c.id===id)!.points.reduce((s,v)=>s+v[1],0)/33;
  expect(mean(x,"mouth-upper")).toBeLessThan(mean(original,"mouth-upper")-.02);
  expect(x.curves.filter(c=>!c.id.startsWith("mouth"))).toEqual(original.curves.filter(c=>!c.id.startsWith("mouth")));
  expect(x.pupils).toEqual(original.pupils);
 }
});
test("optional sclera follows both eyelids, does not replace or move pupil and retains stable mesh",()=>{
 const ink=new THREE.MeshBasicMaterial({color:"#493b30"}),sphere=new THREE.SphereGeometry(.5,12,8);
 const face=createLineFace(ink,sphere,.004,{eyeWhite:true,mouthY:-.063});
 face.apply(facePreset("surprised",1));
 const white=face.group.getObjectByName("left-sclera") as THREE.Mesh;expect(white).toBeTruthy();const attr=white.geometry.getAttribute("position");const first=Array.from(attr.array);expect(attr.count).toBe(33*7);
 face.apply({...neutralFace(),blinkLeft:1,blinkRight:1});expect(face.group.getObjectByName("left-sclera")).toBe(white);expect(Array.from(attr.array)).not.toEqual(first);
 face.apply(facePreset("surprised",1));expect(Array.from(attr.array)).toEqual(first);
 const plain=createLineFace(ink,sphere,.004);plain.apply(neutralFace());expect(plain.group.getObjectByName("left-sclera")).toBeUndefined();
 face.dispose();plain.dispose();sphere.dispose();ink.dispose();
});

test("storybook mouth colors follow lip opening, close cleanly and retain topology on seek",()=>{
 const ink=new THREE.MeshBasicMaterial({color:"#493b30"}),sphere=new THREE.SphereGeometry(.5,12,8);
 const layout={mouthY:-.064,mouthInterior:true};
 const face=createLineFace(ink,sphere,.004,layout);
 const open=facePreset("surprised",1),neutral=neutralFace();
 face.apply(open);
 const colors=["cavity","tongue","teeth"].map(id=>face.group.getObjectByName("mouth-"+id) as THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>);
 const arrays=colors.map(m=>Array.from(m.geometry.getAttribute("position").array));
 expect(colors.map(m=>m.material.color.getHexString())).toEqual(["65353b","c47a78","f2e3ca"]);
 for(const m of colors){expect(m.visible).toBe(true);expect(m.geometry.getAttribute("position").count).toBe(33*7);}
 face.apply({...neutral,jawOpen:.28,mouthPucker:.7});
 for(const [i,m] of colors.entries()){expect(m.visible).toBe(true);expect(Array.from(m.geometry.getAttribute("position").array)).not.toEqual(arrays[i]!);}
 face.apply(neutral);for(const m of colors)expect(m.visible).toBe(false);
 face.apply(open);for(const [i,m] of colors.entries()){expect(face.group.getObjectByName(m.name)).toBe(m);expect(Array.from(m.geometry.getAttribute("position").array)).toEqual(arrays[i]!);}
 const plain=createLineFace(ink,sphere,.004);plain.apply(open);expect(plain.group.getObjectByName("mouth-cavity")).toBeUndefined();
 expect(lineExpression(open,layout).curves).toEqual(lineExpression(open,{mouthY:-.064}).curves);
 face.dispose();plain.dispose();sphere.dispose();ink.dispose();
});
