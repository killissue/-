import type { SketchPrimitive, SketchSurface } from "../../shared/design-sketch";

type Vec3 = readonly [number, number, number];
type Point = readonly [number, number];
type Model = {
  vertices: Vec3[];
  faces: ReadonlyArray<{
    indices: readonly number[];
    normal: Vec3;
    center: Vec3;
  }>;
  radius: number;
};

const unit = ([x,y,z]: Vec3): Vec3 => {
  const length = Math.hypot(x,y,z) || 1;
  return [x/length,y/length,z/length];
};
const subtract = (a: Vec3,b: Vec3): Vec3 => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross = (a: Vec3,b: Vec3): Vec3 => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot = (a: Vec3,b: Vec3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

function convexModel(vertices: Vec3[], indices: number[][], radialNormals = false): Model {
  const faces = indices.map(face => {
    const a = vertices[face[0]!]!, b = vertices[face[1]!]!, c = vertices[face[2]!]!;
    const center = [0,1,2].map(axis => face.reduce((sum, n) => sum + vertices[n]![axis]!, 0) / face.length) as unknown as Vec3;
    const normal = unit(cross(subtract(b,a),subtract(c,a)));
    const outward = dot(center,normal) >= 0;
    return { indices: outward ? face : [...face].reverse(),
      normal: radialNormals ? unit(center) : outward ? normal : unit([-normal[0],-normal[1],-normal[2]]), center };
  });
  return { vertices, faces, radius: Math.max(...vertices.map(v=>Math.hypot(...v))) };
}

const box = convexModel(
  [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]],
  [[0,1,2,3],[4,5,6,7],[0,4,7,3],[1,5,6,2],[3,2,6,7],[0,1,5,4]],
);
const fullTurn = 2 * Math.PI;
const ringAt = (y: number, radius: number, segments: number): Vec3[] =>
  Array.from({ length: segments },(_,i) => {
    const phase = i * fullTurn / segments;
    return [radius*Math.cos(phase),y,radius*Math.sin(phase)];
  });

function cylinderLike(cone: boolean) {
  const n = cone ? 24 : 28;
  const loop = Array.from({length:n},(_,i)=>i);
  const bottom = ringAt(-1,.83,n);
  const vertices: Vec3[] = cone ? [...bottom,[0,1,0]] : [...bottom,...ringAt(1,.83,n)];
  const faces = loop.map(i => {
    const next = (i+1)%n;
    return cone ? [i,next,n] : [i,next,next+n,i+n];
  });
  faces.push(loop);
  if (!cone) faces.push(loop.map(i=>i+n));
  return convexModel(vertices,faces);
}

function ball() {
  const n=24, rows=16;
  const vertices: Vec3[] = [];
  for (let row=1; row<rows; row++) {
    const theta = row * Math.PI / rows;
    vertices.push(...ringAt(Math.cos(theta),Math.sin(theta),n));
  }
  const top=vertices.push([0,1,0])-1, bottom=vertices.push([0,-1,0])-1;
  const faces: number[][]=[];
  for (let i=0; i<n; i++) {
    const next=(i+1)%n;
    faces.push([i,next,top],[bottom,(rows-2)*n+i,(rows-2)*n+next]);
    for (let row=0; row<rows-2; row++) {
      const first=row*n, second=first+n;
      faces.push([first+i,first+next,second+next,second+i]);
    }
  }
  return convexModel(vertices,faces,true);
}

const models: Record<SketchPrimitive["kind"],Model> = { box, sphere:ball(), cylinder:cylinderLike(false), cone:cylinderLike(true) };
const light = unit([-.6,.9,1]);
const half = unit([light[0],light[1],light[2]+1]);
const rad = Math.PI/180;

function rotation3(pose: SketchPrimitive) {
  const [ax,ay,az] = [pose.rotationX*rad,pose.rotationY*rad,pose.rotationZ*rad];
  const [sx,cx,sy,cy,sz,cz] = [Math.sin(ax),Math.cos(ax),Math.sin(ay),Math.cos(ay),Math.sin(az),Math.cos(az)];
  return ([x,y,z]:Vec3):Vec3 => {
    const ky=y*cx-z*sx, kz=y*sx+z*cx;
    const jx=x*cy+kz*sy;
    return [jx*cz-ky*sz,jx*sz+ky*cz,kz*cy-x*sy];
  };
}

export function mixSketchColor(fill: string, target: string, amount: number): string {
  return "#"+[1,3,5].map(i=>{
    const source = parseInt(fill.slice(i,i+2),16), end=parseInt(target.slice(i,i+2),16);
    return Math.round(source+(end-source)*amount).toString(16).padStart(2,"0");
  }).join("");
}

function shade(fill: string, face: Model["faces"][number], normal: Vec3, surface: SketchSurface) {
  const facing=Math.max(0,dot(normal,light)), reflected=Math.max(0,dot(normal,half));
  const haze=surface.roughness;
  const shine=surface.material==="metal" ? .73 : surface.material==="gloss" ? .5 : .08;
  const power=surface.material==="flat" ? 7 : 5+45*(1-haze);
  const highlight=Math.pow(reflected,power)*shine*(surface.material==="flat" ? 1 : 1-.47*haze);
  const diffuse=(facing-.58)*(surface.material==="metal" ? .88 : surface.material==="flat" ? .58 : .70);
  // Variation in model coordinates (not on the screen) gives curved solids a grain that turns with them.
  const [x,y,z]=face.center;
  const texture=surface.texture==="none" ? 0 :
    (surface.texture==="brushed" ? Math.sin(y*29/surface.textureScale)*.062 :
      surface.texture==="grid" ? Math.min(Math.abs(Math.sin(x*13/surface.textureScale)),Math.abs(Math.sin(y*13/surface.textureScale)),Math.abs(Math.sin(z*13/surface.textureScale)))*.12-.053 :
      Math.sin((x*37+y*19+z*64)/surface.textureScale)*.082)*surface.textureStrength;
  const tone=Math.round((diffuse+highlight+texture)*40)/40;
  return mixSketchColor(fill,tone>=0?"#fff5e3":"#101828",Math.min(.95,Math.abs(tone)));
}

const xy = (point: Point) => point.map(value=>Math.round(value*10)/10).join(" ");
/** Orthographic 3D mesh, convex backface occlusion, normals and a fixed light.
 * Output is SVG paths so it renders identically offline, in browser, and as a proof frame. */
export function projectSketchPrimitive(pose: SketchPrimitive, surface: SketchSurface, fill: string, width: number, height: number) {
  const model=models[pose.kind], rotate=rotation3(pose);
  const scale=.49*Math.min(width,height)/model.radius;
  const coords=model.vertices.map(vertex=>{
    const [x,y]=rotate(vertex);
    return [width/2+x*scale,height/2-y*scale] as const;
  });
  const grouped=new Map<string,string>();
  const edges=new Map<string,readonly [number,number]>();
  const litFaces=model.faces.filter(face=>rotate(face.normal)[2]>1e-7);
  for (const face of litFaces) {
    const path="M"+face.indices.map(index=>xy(coords[index]!)).join(" ")+"Z";
    const paint=shade(fill,face,rotate(face.normal),surface);
    grouped.set(paint,(grouped.get(paint)??"")+path);
    for (let i=0;i<face.indices.length;i++) {
      const a=face.indices[i]!,b=face.indices[(i+1)%face.indices.length]!;
      const key=a<b ? a+":"+b : b+":"+a;
      if (edges.has(key)) edges.delete(key);
      else edges.set(key,[a,b]);
    }
  }
  // All supported meshes are convex; visible boundary edges form closed projected loops.
  const next=new Map([...edges.values()]);
  let outline="";
  while (next.size) {
    const start=next.keys().next().value!;
    outline+="M"+xy(coords[start]!);
    let cursor=start;
    while (next.has(cursor)) {
      const end=next.get(cursor)!;
      next.delete(cursor);
      outline+=" "+xy(coords[end]!);
      cursor=end;
    }
    if (cursor===start) outline+="Z";
  }
  return { fills:[...grouped], outline };
}
