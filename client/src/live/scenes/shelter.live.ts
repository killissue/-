import type { LiveScene } from "../../../../shared/live-preview";
import { shotScenes } from "../../../../shared/shot-scenes";
import { shelterArt } from "./shelter-art.js";

export default function create():LiveScene<null> {
  const draw=shelterArt();
  const info=shotScenes.shelter;
  return {...info,initial:()=>null,draw(ctx,frame,values) {
    // The original animation clock is independent of where the shot is placed.
    draw(ctx,(frame+45)/info.fps,values.impact!);
  }};
}
