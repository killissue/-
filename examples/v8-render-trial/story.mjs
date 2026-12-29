import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {storyStageSchema} from "../../shared/story-stage.ts";
import {DEFAULT_RENDER_DIRECTION,renderPresets} from "../../shared/render-direction.ts";
import {storybookPersonas} from "../../shared/storybook-persona.ts";

export const FPS=12,DURATION=4,FRAMES=48;
const moss=storybookPersonas.moss;
const soundRef="/guides/design-assets/real-foley-evening/village-evening.mp3";
export function soundPin(root){
 const bytes=readFileSync(resolve(root,"library",soundRef.slice(1)));
 return {ref:soundRef,sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length};
}
export function story(root){
 return storyStageSchema.parse({
  title:"苔青 · 溪谷来信",
  duration:DURATION,
  environment:{floor_color:"#cfc6b4",background_color:"#c5d0c8",light_color:"#fff4df",light_intensity:1.15,fill_intensity:.42,light_position:[-3.5,7,4]},
  camera:{position:[0.2,1.35,6.4],target:[0,1.02,0],fov:32,keys:[
   {time:4,position:[1.15,1.28,5.5],target:[0.1,1.0,0.1],fov:30,ease:"smooth"},
  ]},
  spring:{mode:"圆形",style:"晚霞",set:"溪谷",x:-1.6,z:0,width:1.5,wind:.8,noise:.45,reverse:false,start:0,end:.9},
  field_tracks:[{id:"letter",target:"对象",exit:false,options:{start:.15,end:.85}}],
  transfers:[{id:"note",from:"glyph",to:"card",start:.6,end:2.4,count:480,seed:73,arc:.7,bend:0,spread:.4,turns:.6,tint:"#d6ad65",stagger:.22}],
  render_direction:{...DEFAULT_RENDER_DIRECTION,quality:"auto",...renderPresets["暖色晚霞"]},
  environment_audio:[{id:"evening",asset:soundPin(root),gain:.28,link:"master",invert:false,offset:0}],
  objects:[
   {id:"moss",name:"苔青",kind:"actor",color:moss.shirt,position:[-1.15,0,.15],rotation:[0,18,0],scale:[1.02,1.02,1.02],gesture:"idle",
    actor_look:{kind:"line-art",ink:"#4d3b34",stroke:.0048,surface:"storybook",character:"human",persona:"moss"},
    field_response:"生长",keys:[
     {time:1.2,position:[-.55,0,.35],rotation:[0,8,0],gesture:"walk",cue:"走近石台"},
     {time:2.6,position:[-.2,0,.55],rotation:[0,-6,0],gesture:"reach",cue:"伸手接住来信"},
     {time:3.8,position:[-.2,0,.55],rotation:[0,0,0],gesture:"idle"},
    ]},
   {id:"glyph",name:"飞鸟字",kind:"box",graphic:{kind:"text",text:"青"},color:"#f3efe4",position:[1.35,.85,-.2],rotation:[0,-12,0],scale:[1.1,.7,.2],field_track:"letter",field_response:"聚合",keys:[]},
   {id:"card",name:"信笺",kind:"box",graphic:{kind:"diamond"},color:"#e7d7b1",position:[.35,.72,.7],rotation:[0,16,0],scale:[.55,.55,.12],keys:[]},
   {id:"stone",name:"石台",kind:"box",color:"#8d8678",position:[.15,0,.55],rotation:[0,8,0],scale:[1.15,.28,.7],surface_profile:{kind:"cel",role:"stone"},keys:[]},
  ],
 });
}
