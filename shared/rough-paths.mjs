// One actual Rough.js generator for the native SVG painter and optional CLI.
// Always allocate a fresh option object and use declared non-zero seed.
import rough from "roughjs";
export const defaultRoughStyle=Object.freeze({seed:2718,roughness:1.05,bowing:.75,fillStyle:"hachure"});
/** @param {string} d @param {{seed:number,roughness:number,bowing:number,fillStyle:string,fill:string,stroke:string,strokeWidth:number}} style */
export function roughSvgPaths(d,style){
 const generator=rough.generator();
 return generator.toPaths(generator.path(d,{...style,hachureGap:7,fillWeight:1.2,preserveVertices:true}));
}
