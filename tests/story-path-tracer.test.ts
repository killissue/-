import {describe,test,expect} from "bun:test";
import * as THREE from "three";
import {renderStoryPathTrace} from "../client/src/story-stage/story-path-tracer";
const view=(x=0,y=0,z=4,lookY=0)=>{
  const camera=new THREE.PerspectiveCamera(35,1,.04,100);camera.position.set(x,y,z);camera.lookAt(0,lookY,0);return camera;
};
const params={width:20,height:20,samples:4,bounces:3,seed:723};
const center=(result:ReturnType<typeof renderStoryPathTrace>)=>{
  const i=(Math.floor(result.height/2)*result.width+Math.floor(result.width/2))*4;
  return Array.from(result.pixels.slice(i,i+4));
};

describe("story-stage CPU reference path tracing",()=>{
  test("seeds repeat at a fixed scene; no camera projection mutation",()=>{
    const scene=new THREE.Scene();scene.background=new THREE.Color("#344556");
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(.7,12,8),new THREE.MeshStandardMaterial({color:"#b37b4c"})));
    scene.add(new THREE.HemisphereLight("#fff4d8","#405365",2));
    const camera=view(),aspect=camera.aspect;
    const a=renderStoryPathTrace(scene,camera,params),b=renderStoryPathTrace(scene,camera,params);
    const c=renderStoryPathTrace(scene,camera,{...params,seed:724});
    expect(a.pixels).toEqual(b.pixels);expect(a.pixels).not.toEqual(c.pixels);
    expect(a.report.triangles).toBeGreaterThan(100);expect(a.report.meshCount).toBe(1);expect(camera.aspect).toBe(aspect);
  });
  test("nearest visible surface blocks the object behind it; exclusion is explicit",()=>{
    const scene=new THREE.Scene();scene.background=new THREE.Color("#000000");
    const front=new THREE.Mesh(new THREE.BoxGeometry(1.4,1.4,.3),new THREE.MeshBasicMaterial({color:"#ff0000"}));
    const rear=new THREE.Mesh(new THREE.BoxGeometry(1.4,1.4,.3),new THREE.MeshBasicMaterial({color:"#0000ff"}));
    front.position.z=.4;rear.position.z=-.4;scene.add(front,rear);
    const a=renderStoryPathTrace(scene,view(),params),b=renderStoryPathTrace(scene,view(),{...params,exclude:[front]});
    expect(center(a)[0]).toBeGreaterThan(180);expect(center(a)[2]).toBe(0);
    expect(center(b)[2]).toBeGreaterThan(180);expect(center(b)[0]).toBe(0);
    expect(a.report.triangles).toBe(24);expect(b.report.triangles).toBe(12);
    expect(front.visible).toBe(true);
  });
  test("secondary light path changes diffuse surface under sky illumination",()=>{
    const scene=new THREE.Scene();scene.background=new THREE.Color("#000000");
    const panel=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshStandardMaterial({color:"#ffffff",roughness:1}));
    scene.add(panel,new THREE.HemisphereLight("#ffffff","#ffffff",2));
    const one=renderStoryPathTrace(scene,view(),{...params,bounces:1});
    const two=renderStoryPathTrace(scene,view(),{...params,bounces:2});
    expect(center(one)).toEqual([0,0,0,255]);expect(center(two)[0]).toBeGreaterThan(100);
  });
  test("second path segment reflects an emitter that primary camera rays cannot see",()=>{
    const scene=new THREE.Scene();scene.background=new THREE.Color("#000000");
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.MeshStandardMaterial({color:"#ffffff",metalness:1,roughness:0})));
    const emitter=new THREE.Mesh(new THREE.PlaneGeometry(5,5),new THREE.MeshStandardMaterial({color:"#000000",emissive:"#ff1000",emissiveIntensity:2}));
    emitter.position.z=4.6;scene.add(emitter);
    const a=renderStoryPathTrace(scene,view(),{...params,bounces:1});
    const b=renderStoryPathTrace(scene,view(),{...params,bounces:2});
    expect(center(a)).toEqual([0,0,0,255]);expect(center(b)[0]).toBeGreaterThan(180);expect(center(b)[2]).toBe(0);
  });
  test("light shadow rays are blocked even when camera can see the receiver",()=>{
    const scene=new THREE.Scene();scene.background=new THREE.Color("#000000");
    const floor=new THREE.Mesh(new THREE.PlaneGeometry(20,20),new THREE.MeshStandardMaterial({color:"#ffffff"}));
    floor.rotation.x=-Math.PI/2;scene.add(floor);
    const light=new THREE.DirectionalLight("#ffffff",3);light.position.set(4,4,0);scene.add(light,light.target);
    const occluder=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),new THREE.MeshStandardMaterial({color:"#ffffff"}));
    occluder.position.set(1,1,0);scene.add(occluder);
    const camera=view(0,3,4,0);
    const withBlocker=renderStoryPathTrace(scene,camera,{...params,bounces:1});
    const without=renderStoryPathTrace(scene,camera,{...params,bounces:1,exclude:[occluder]});
    expect(center(without)[0]).toBeGreaterThan(130);expect(center(withBlocker)[0]).toBeLessThan(center(without)[0]!*.5);
  });
  test("reports material approximation, and rejects work beyond the bounded budget",()=>{
    const scene=new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial({transparent:true,opacity:.5,map:new THREE.Texture()})));
    const out=renderStoryPathTrace(scene,view(),{width:4,height:4,samples:1,bounces:1});
    expect(out.report.warnings.some(x=>x.includes("透明"))).toBe(true);
    expect(out.report.warnings.some(x=>x.includes("纹理"))).toBe(true);
    expect(()=>renderStoryPathTrace(scene,view(),{width:480,height:270,samples:32,bounces:6})).toThrow("预算");
    expect(()=>renderStoryPathTrace(scene,view(),{seed:-1})).toThrow("随机种子");
  });
});

test("geometry-guided denoising reduces interior noise without blending distinct surfaces",()=>{
 const scene=new THREE.Scene();scene.background=new THREE.Color("#000000");
 const a=new THREE.Mesh(new THREE.PlaneGeometry(3,4),new THREE.MeshStandardMaterial({color:"#d22a10",roughness:.85}));a.position.x=-1.5;
 const b=new THREE.Mesh(new THREE.PlaneGeometry(3,4),new THREE.MeshStandardMaterial({color:"#1450e2",roughness:.85}));b.position.x=1.5;
 scene.add(a,b,new THREE.HemisphereLight("#ffffff","#171717",2));
 const camera=view(),p={width:48,height:32,samples:2,bounces:3,seed:1234};
 const raw=renderStoryPathTrace(scene,camera,p),clean=renderStoryPathTrace(scene,camera,{...p,denoise:true});
 const noise=(pixels:Uint8ClampedArray)=>{let sum=0,n=0;for(let y=8;y<24;y++)for(let x=7;x<18;x++){let i=(y*48+x)*4;sum+=(pixels[i]!-pixels[i+4]!)**2;n++;}return sum/n;};
 expect(noise(clean.pixels)).toBeLessThan(noise(raw.pixels)*.5);
 expect(clean.report.denoised).toBe(true);
 expect(clean.pixels).toEqual(renderStoryPathTrace(scene,camera,{...p,denoise:true}).pixels);
 // Distinct material boundary remains red on the left and blue on the right.
 const l=(16*48+21)*4,r=(16*48+26)*4;
 expect(clean.pixels[l]!).toBeGreaterThan(clean.pixels[l+2]!*2);
 expect(clean.pixels[r+2]!).toBeGreaterThan(clean.pixels[r]!*2);
 console.log("Denoising same-sample adjacent variation",noise(raw.pixels),noise(clean.pixels));
});
