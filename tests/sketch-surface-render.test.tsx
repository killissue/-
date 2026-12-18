import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SketchPicture } from "../client/src/SketchPicture";
import {selectSketchRenderer} from "../shared/sketch-appearance.mjs";
import { projectSketchPrimitive } from "../client/src/sketch-primitive";
import {
  defaultSketchPrimitive, defaultSketchSurface, type SketchDocument, type SketchKeyframe, type SketchShape,
} from "../shared/design-sketch";

const shape: SketchShape = {
  id:"paper",kind:"rect", name:"纸纹",x:20,y:20,w:30,h:40,fill:"#8ca8c6",stroke:"#24202a",
  opacity:100,rotation:0,border:false,shadow:true,text:"",note:"",
  locks:{position:false,color:false,order:false},
};

test("SVG evidence namespaces paint, silhouettes, and global shadow even for adjacent imported IDs",()=>{
  const frame:SketchKeyframe = {
    id:"first",frame:0,background:"#17212c",lockBackground:false,note:"",
    shapes:[
      {...shape,surface:{...defaultSketchSurface,material:"matte",texture:"paper"}},
      {...shape,id:"paper-tex",kind:"figure",pose:"front"},
      {...shape,id:"shadow",kind:"figure",pose:"front"},
      {...shape,id:"solid",kind:"primitive3d",primitive:defaultSketchPrimitive},
    ],
  };
  const output=renderToStaticMarkup(<SketchPicture frame={frame} aspect="wide" characterSource={()=>"data:image/svg+xml;base64,PHN2Zy8+"}/>);
  const ids=[...output.matchAll(/\sid="([^"]+)"/g)].map(match=>match[1]);
  expect(ids.length).toBeGreaterThanOrEqual(6);
  expect(new Set(ids).size).toBe(ids.length);
  for(const reference of output.matchAll(/url\(#([^\)]+)\)/g)) expect(ids).toContain(reference[1]);
  expect(output).toContain('data-sketch-texture="paper"');
  expect(output).toContain('data-sketch-primitive="box"');
  expect(output).not.toContain("<canvas");
});

test("XYZ rotations change the projected solid rather than turning a fixed 2D sticker",()=>{
  const surface={...defaultSketchSurface,material:"metal" as const};
  const at=(pose=defaultSketchPrimitive)=>projectSketchPrimitive(pose,surface,shape.fill,320,235);
  const base=at();
  expect(base.fills.length).toBe(3);
  expect(new Set([
    base.outline,
    at({...defaultSketchPrimitive,rotationX:12}).outline,
    at({...defaultSketchPrimitive,rotationY:-49}).outline,
    at({...defaultSketchPrimitive,rotationZ:38}).outline,
  ]).size).toBe(4);
  const minus=at({...defaultSketchPrimitive,rotationY:-180});
  const plus=at({...defaultSketchPrimitive,rotationY:180});
  expect(minus).toEqual(plus);
  expect(at({...defaultSketchPrimitive,kind:"sphere"}).fills.length).toBeGreaterThan(6);
});

test("plain and styled papers default to SVG; old Pixi must be explicit and cannot silently drop appearance",()=>{
  const frame:SketchKeyframe={id:"first",frame:0,background:"#17212c",lockBackground:false,note:"",shapes:[shape]};
  const plain:SketchDocument={title:"Plain",anchor:null,aspect:"wide",fps:24,frames:24,keyframes:[frame]};
  const withMaterial={...plain,keyframes:[{...frame,shapes:[{...shape,surface:{...defaultSketchSurface,material:"metal" as const}}]}]};
  expect(selectSketchRenderer(plain)).toBe("svg");
  expect(selectSketchRenderer(withMaterial)).toBe("svg");
  expect(selectSketchRenderer(plain,"pixi")).toBe("pixi");
  expect(()=>selectSketchRenderer(withMaterial,"pixi")).toThrow("不支持此稿");
  expect(()=>selectSketchRenderer(plain,"canvas")).toThrow("只接受");
});
