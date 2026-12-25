// Per-adapter declaration: version independently of the dispatcher so adding
// a new trusted adapter does not stale this scene.
import {z} from "zod";
import type {shotScenes as legacy} from "./shot-scenes";
import {defaultWind} from "./sketch-wind";

type ShotInfo=(typeof legacy)[keyof typeof legacy];
export const windTitleInfo:ShotInfo={
  title:"风吹立体字",width:360,height:640,fps:30,frames:145,focus:32,
  objects:["glyphs","shadow","background","camera"],
  controls:[
    {key:"wind",label:"风力",unit:"系数",initial:defaultWind.wind,min:.3,max:1.4,step:.05,from:1,
      object_id:"glyphs",affects:["glyphs","shadow"]},
    {key:"overlap",label:"字间惯性压缩",unit:"系数",initial:defaultWind.overlap,min:0,max:1.3,step:.05,from:1,
      object_id:"glyphs",affects:["glyphs","shadow"]},
    {key:"shadowDepth",label:"前后投影深度差",unit:"系数",initial:defaultWind.shadowDepth,min:0,max:1.25,step:.05,
      object_id:"shadow",affects:["shadow"]},
    {key:"fade",label:"远端投影衰减",unit:"系数",initial:defaultWind.fade,min:0,max:1,step:.05,
      object_id:"shadow",affects:["shadow"]},
  ],
};

export const defaultShotTitle="风吹立体字";
// A narrow, non-executable data input. No font, path, markup, shape code,
// external asset or user script is accepted through the shot binding.
export const shotTitleSchema=z.string().regex(/^[\p{Script=Han}A-Za-z0-9]{1,7}$/u,"标题仅支持 1–7 个汉字、ASCII 字母或数字");
