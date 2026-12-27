// Repo integration. Existing standalone spatial-source.zip stays self-contained
// and unchanged; the new Forma action library is an optional host-side entry.
import {createPublicSignFigure} from "../../library/guides/design-assets/public-sign-figure/motion/spatial/figure.mjs";
import {actionLibrary,publicSignActionPose} from "../../shared/skeletal-motion/action-library.mjs";
export {actionLibrary,publicSignActionPose};
export function createPublicSignActionPlayer(THREE,options){
 const figure=createPublicSignFigure(THREE,options);
 return {...figure,applyAction(id,time,appearance){
  const pose=publicSignActionPose(id,time);
  figure.apply(pose,appearance);
  return pose;
 }};
}
