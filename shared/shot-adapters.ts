// Registered trusted adapters. Keep legacy declarations unchanged: their exact
// source bytes are part of existing frozen shelter/fiber fingerprints.
import {z} from "zod";
import {shotScenes as legacy} from "./shot-scenes";
import {windTitleInfo} from "./wind-title-controls";
export {defaultShotTitle,shotTitleSchema} from "./wind-title-controls";

export const shotAdapters={...legacy,"wind-title":windTitleInfo};
// An end bound needs explicit proof of stateless rendering; default is conservative.
export const shotFiniteIntervals=new Set<keyof typeof shotAdapters>(["shelter"]);
export const shotAdapterSchema=z.enum(Object.keys(shotAdapters) as (keyof typeof shotAdapters)[]);
export const shotAdapterDescription=Object.entries(shotAdapters).map(([id,info])=>
  id+"："+info.frames+" 帧 / "+info.fps+" fps；"+info.controls.map(c=>c.key+" "+c.min+"–"+c.max+" 步长 "+c.step).join("、")).join("；");
