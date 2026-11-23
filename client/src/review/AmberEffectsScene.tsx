import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, EffectComposer } from "@react-three/postprocessing";
import { AdditiveBlending, Color, DataTexture, LinearFilter, MeshBasicMaterial, type Group, type Mesh } from "three";
import {
  BatchedRenderer, ColorOverLife, ConeEmitter, ConstantValue, Gradient, GravityForce,
  IntervalValue, ParticleSystem, Vector3,
} from "three.quarks";
import type { EffectRecipe, EffectValues } from "../../../shared/effect-tuning";

type Scene = {recipe:EffectRecipe;values:EffectValues;frame:number};
const fixedSeed = 0x5c31defb;
const center = .30;

function generator() {
  let seed=fixedSeed;
  return () => {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}

function Burst({recipe,values,frame}:Scene) {
  const density=values.particles;
  const effect=useMemo(()=>{
    const pixels=new Uint8Array(32*32*4);
    for(let row=0;row<32;row++) for(let column=0;column<32;column++){
      const index=(row*32+column)*4;
      const radius=Math.hypot((row-15.5)/15.5,(column-15.5)/15.5);
      pixels.set([255,255,255,Math.round(255*Math.max(0,1-radius)**1.1)],index);
    }
    const texture=new DataTexture(pixels,32,32);
    texture.minFilter=texture.magFilter=LinearFilter;
    texture.needsUpdate=true;
    const material=new MeshBasicMaterial({color:"white",map:texture,transparent:true,depthWrite:false,blending:AdditiveBlending,toneMapped:false});
    const batch=new BatchedRenderer();
    const systems=[.72,.28].map((ratio,index)=>{
      const particles=index===0?Math.round(density*ratio):density-Math.round(density*.72);
      const system=new ParticleSystem({
        material,looping:false,duration:recipe.frames/recipe.fps,worldSpace:true,
        shape:new ConeEmitter({radius:index===0?.21:.33,angle:index===0?1.37:1.16,thickness:.90}),
        startLife:new IntervalValue(index===0?.3:.65,index===0?.94:1.5),
        startSpeed:new IntervalValue(index===0?1.75:.65,index===0?4.65:2.65),
        startSize:new IntervalValue(index===0?.027:.017,index===0?.088:.055),
        emissionOverTime:new ConstantValue(0),
        emissionBursts:[{time:(recipe.burst_frame-.5)/recipe.fps,count:new ConstantValue(particles),cycle:1,interval:0,probability:1}],
        behaviors:[
          new GravityForce(new Vector3(center,-4,0),18),
          new ColorOverLife(new Gradient(
            [[new Vector3(3.1,1.6,.27),0],[new Vector3(1.88,.57,.085),.34],[new Vector3(.43,.10,.025),1]],
            [[1,0],[.8,.3],[0,1]])),
        ],
      });
      system.emitter.rotation.x=-Math.PI/2;
      system.emitter.position.set(center,.72,0);
      batch.addSystem(system);
      return system;
    });
    return {batch,systems,material,texture,at:-1,initialized:false,random:generator()};
  },[density,recipe.burst_frame,recipe.fps,recipe.frames]);
  useEffect(()=>()=>{
    for(const system of effect.systems) system.dispose();
    for(const batch of effect.batch.batches) batch.dispose();
    effect.material.dispose();
    effect.texture.dispose();
  },[effect]);
  useFrame(({gl})=>{
    if(!effect.initialized) {
      // Register renderer settings before the first simulated tick.
      effect.batch.update(0);
      effect.initialized=true;
    }
    if(frame!==effect.at) {
      if(frame<effect.at) {
        effect.random=generator();
        for(const system of effect.systems) system.restart();
        effect.at=-1;
      }
      // Quarks uses synchronous Math.random calls; replay a fixed stream when scrubbing backwards.
      const original=Math.random;
      try {
        Math.random=effect.random;
        while(effect.at<frame) {
          effect.batch.update(1/recipe.fps);
          effect.at++;
        }
      } finally {Math.random=original;}
    }
    gl.domElement.dataset.liveParticles=String(effect.systems.reduce((sum,system)=>sum+system.particleNum,0));
  },-2);
  return <group>
    <primitive object={effect.batch}/>
    {effect.systems.map(system=><primitive key={system.emitter.uuid} object={system.emitter}/>)}
  </group>;
}

function Amber({recipe,frame,values}:Scene) {
  const body=useRef<Group>(null);
  const ripple=useRef<Mesh>(null);
  const warm=useMemo(()=>new Color("#522438"),[]);
  const cool=useMemo(()=>new Color("#0f1936"),[]);
  const backdrop=useMemo(()=>new Color(),[]);
  useFrame(({camera,scene})=>{
    const elapsed=(frame-recipe.burst_frame)/recipe.fps;
    const preparation=Math.min(1,Math.max(0,(frame-(recipe.burst_frame-16))/16));
    const shape=elapsed<0?preparation**2:Math.exp(-5.4*elapsed)*Math.cos(elapsed*18);
    const squish=shape*values.rebound;
    if(body.current){
      const tall=1-.42*squish;
      body.current.scale.set(1+.23*squish,tall,1+.17*squish);
      body.current.position.set(center,.25+.72*tall+.19*Math.max(0,-squish),0);
    }
    if(ripple.current) {
      ripple.current.visible=elapsed>=0&&elapsed<.73;
      const radius=1+Math.max(0,elapsed)*2.8;
      ripple.current.scale.setScalar(radius);
      (ripple.current.material as MeshBasicMaterial).opacity=.47*Math.exp(-4.9*Math.max(0,elapsed));
    }
    const heat=elapsed<0?.44*preparation**2:.5*Math.exp(-4*Math.max(0,elapsed-.06));
    backdrop.copy(cool).lerp(warm,heat);
    scene.background=backdrop;
    camera.position.set(3.35-.17*frame/recipe.frames,2.55,6.23-.32*frame/recipe.frames);
    camera.lookAt(-.25,1.11,0);
  },-3);
  return <>
    <fog attach="fog" args={["#111833",9,24]}/>
    <ambientLight intensity={.65} color="#a9b1ff"/>
    <directionalLight castShadow color="#fff0c8" intensity={3.1} position={[1.5,5,3.2]} shadow-mapSize={[1024,1024]}/>
    <pointLight color="#38c6e7" intensity={29} position={[-3.6,1.9,0.1]}/>
    <pointLight color="#ca4d94" intensity={15} position={[3.6,1.85,-3.2]}/>
    <mesh rotation={[-Math.PI/2,0,0]} position={[0,-.19,0]} receiveShadow>
      <planeGeometry args={[34,34]}/><meshStandardMaterial color="#151d37" roughness={.69} metalness={.18}/>
    </mesh>
    <group position={[center,0,0]}>
      <mesh castShadow receiveShadow position={[0,-.04,0]} rotation={[0,Math.PI/6,0]}>
        <cylinderGeometry args={[1.67,1.89,.26,6]}/><meshStandardMaterial color="#212e45" roughness={.44} metalness={.55}/>
      </mesh>
      <mesh position={[0,.115,0]} rotation={[0,Math.PI/6,0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.49,1.64,.25,6]}/><meshStandardMaterial color="#324c62" roughness={.30} metalness={.68}/>
      </mesh>
      <mesh position={[0,.255,0]} rotation={[-Math.PI/2,0,Math.PI/12]}>
        <ringGeometry args={[1.18,1.195,64]}/><meshBasicMaterial color="#72b6c2" transparent opacity={.43}/>
      </mesh>
      <mesh ref={ripple} position={[0,.26,0]} rotation={[-Math.PI/2,0,0]} visible={false}>
        <ringGeometry args={[.75,.766,80]}/><meshBasicMaterial color="#ffc076" opacity={.0} transparent depthWrite={false}/>
      </mesh>
      <mesh position={[0,1.24,-.58]} rotation={[.18,.43,-.40]}>
        <torusGeometry args={[1.54,.010,8,96,Math.PI*1.72]}/><meshStandardMaterial color="#7385b0" emissive="#3b506f" emissiveIntensity={.75} transparent opacity={.45}/>
      </mesh>
      <mesh position={[0,1.23,-.77]} rotation={[.13,-.46,.23]}>
        <torusGeometry args={[1.63,.007,8,96,Math.PI*1.44]}/><meshBasicMaterial color="#7388ae" transparent opacity={.25}/>
      </mesh>
    </group>
    <group ref={body} position={[center,.97,0]}>
      <mesh castShadow>
        <sphereGeometry args={[.72,64,40]}/>
        <meshPhysicalMaterial color="#f79739" roughness={.245} metalness={.22} clearcoat={.93} clearcoatRoughness={.13}
          emissive="#6f2204" emissiveIntensity={.85}/>
      </mesh>
      <mesh rotation={[.95,.35,.28]} scale={[1,1,.976]}>
        <torusGeometry args={[.72,.009,8,96,Math.PI*1.78]}/><meshBasicMaterial color={[2,.77,.21]} toneMapped={false}/>
      </mesh>
      <mesh rotation={[-.35,1.27,.64]}>
        <torusGeometry args={[.721,.0045,8,96,Math.PI*1.35]}/><meshBasicMaterial color="#ffdd7d" transparent opacity={.66}/>
      </mesh>
    </group>
  </>;
}

function FrameReceipt({frame,values}:Pick<Scene,"frame"|"values">) {
  const invalidate=useThree(state=>state.invalidate);
  useEffect(()=>invalidate(),[frame,values,invalidate]);
  useFrame(({gl})=>{
    gl.domElement.dataset.renderFrame=String(frame);
    gl.domElement.dataset.renderValues=`${values.rebound}/${values.particles}/${values.bloom}`;
  },2);
  return null;
}

export function AmberEffectsScene(scene:Scene) {
  return <Canvas shadows frameloop="demand" dpr={1}
    camera={{fov:37,position:[3.35,2.55,6.23]}}
    gl={{antialias:false,alpha:false,preserveDrawingBuffer:true}}
    fallback={<p role="status">此设备无法运行 WebGL 预览，可播放已交付视频。</p>}>
    <Amber {...scene}/>
    <Burst {...scene}/>
    <EffectComposer multisampling={0}>
      <Bloom intensity={scene.values.bloom} luminanceThreshold={.92} luminanceSmoothing={.19} mipmapBlur/>
    </EffectComposer>
    <FrameReceipt frame={scene.frame} values={scene.values}/>
  </Canvas>;
}
