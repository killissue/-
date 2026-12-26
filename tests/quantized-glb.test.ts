import {expect,test} from "bun:test";
import {inspectGlbParts} from "../shared/glb-inspect.mjs";

test("quantized GLB positions require declared extension and bounded data",()=>{
  const check=(required:boolean,count:number)=>{
    const doc={asset:{version:"2.0"},extensionsRequired:required?["KHR_mesh_quantization"]:[],
      meshes:[{primitives:[{attributes:{POSITION:0}}]}],
      accessors:[{componentType:5122,normalized:true,type:"VEC3",count,bufferView:0}],
      bufferViews:[{buffer:0,byteStride:8,byteLength:24}],buffers:[{byteLength:24}]};
    const raw=JSON.stringify(doc);
    const json=Buffer.from(raw.padEnd(Math.ceil(raw.length/4)*4));
    const head=Buffer.alloc(20),bin=Buffer.alloc(8),size=json.length+52;
    head.write("glTF");head.writeUInt32LE(2,4);head.writeUInt32LE(size,8);
    head.writeUInt32LE(json.length,12);head.write("JSON",16);
    bin.writeUInt32LE(24);bin.write("BIN",4);
    return inspectGlbParts(head,json,bin,size);
  };
  expect(check(true,3).meshes).toBe(1);
  expect(()=>check(false,3)).toThrow();
  expect(()=>check(true,4)).toThrow();
});
