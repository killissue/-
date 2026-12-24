import type { Control, SceneInfo } from "./live-preview";

// Pure declarations shared by the real Canvas factories and the read-only inspector.
// A new adapter must declare every affected object, including coupled channels.
type ShotInfo = Omit<SceneInfo,"controls"> & {
  objects:string[];
  controls:(Control & {object_id:string; unit:string; affects:string[]})[];
};
export const shotScenes:Record<"shelter"|"fiber",ShotInfo>={
  shelter:{
    title:"风与根 · 落罩",width:216,height:384,fps:30,frames:60,focus:29,
    objects:["dust","actor","camera","glass"],
    controls:[{key:"impact",label:"扬尘范围",unit:"倍",object_id:"dust",affects:["dust"],
      // dust() is active only for 2.31 < (frame+45)/30 < 2.86.
      // Conservative integer envelope [24,41); this is derived from source, not observed differences.
      initial:1,min:0,max:2,step:.1,from:24,until:41}],
  },
  fiber:{
    title:"棉线拉伸与断裂",width:800,height:520,fps:24,frames:144,focus:74,
    objects:["threads","fabric","camera"],
    controls:[
      {key:"fibers",label:"纤维束数",unit:"束",min:8,max:96,step:1,initial:44},
      {key:"threshold",label:"断裂伸长",unit:"px",min:40,max:180,step:2,initial:124,from:40},
      {key:"spring",label:"回缩力度",unit:"系数",min:.02,max:.4,step:.01,initial:.15,from:40},
      {key:"drag",label:"阻尼",unit:"系数",min:.04,max:.6,step:.01,initial:.21,from:40}
    ].map(c=>({...c,object_id:"threads",affects:["threads"]})),
  },
};
