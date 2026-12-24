export function sampleGlb(x=0, external=false) {
  const pos=Buffer.alloc(36);
  [x,-.25,0,x+.18,.25,0,x+.36,-.25,0].forEach((v,i)=>pos.writeFloatLE(v,i*4));
  const doc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[x,-.25,0],max:[x+.36,.25,0]}],
    bufferViews:[{buffer:0,byteLength:36,target:34962}],buffers:[{byteLength:36}],...(external&&{images:[{uri:"external.png"}]})};
  let json=JSON.stringify(doc);json=json.padEnd(Math.ceil(Buffer.byteLength(json)/4)*4," ");
  const chunk=(size:number,tag:string)=>{const b=Buffer.alloc(8);b.writeUInt32LE(size,0);b.write(tag,4);return b;};
  const head=Buffer.alloc(12);head.write("glTF",0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+36,8);
  return Buffer.concat([head,chunk(json.length,"JSON"),Buffer.from(json),chunk(pos.length,"BIN\0"),pos]);
}

export function sampleBoxGlb() {
  const vertices=[[-1,-.6,-.4],[1,-.6,-.4],[1,.6,-.4],[-1,.6,-.4],[-1,-.6,.4],[1,-.6,.4],[1,.6,.4],[-1,.6,.4]];
  const faces=[[0,3,2,1],[4,5,6,7],[0,4,7,3],[1,2,6,5],[0,1,5,4],[3,7,6,2]];
  const pos=Buffer.alloc(6*6*12);let offset=0;
  for(const f of faces)for(const i of [f[0]!,f[1]!,f[2]!,f[0]!,f[2]!,f[3]!])for(const value of vertices[i]!) {pos.writeFloatLE(value,offset);offset+=4;}
  const doc={asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[.16,.68,.77,1],metallicFactor:.25,roughnessFactor:.35}}],
    accessors:[{bufferView:0,componentType:5126,count:36,type:"VEC3",min:[-1,-.6,-.4],max:[1,.6,.4]}],bufferViews:[{buffer:0,byteLength:pos.length,target:34962}],buffers:[{byteLength:pos.length}]};
  let json=JSON.stringify(doc);json=json.padEnd(Math.ceil(Buffer.byteLength(json)/4)*4," ");
  const chunk=(size:number,tag:string)=>{const b=Buffer.alloc(8);b.writeUInt32LE(size,0);b.write(tag,4);return b;};
  const head=Buffer.alloc(12);head.write("glTF",0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+pos.length,8);
  return Buffer.concat([head,chunk(json.length,"JSON"),Buffer.from(json),chunk(pos.length,"BIN\0"),pos]);
}

export function sampleTexturedBoxGlb(){
  const glb=sampleBoxGlb(),jsonSize=glb.readUInt32LE(12);
  const doc=JSON.parse(glb.subarray(20,20+jsonSize).toString());
  const pos=glb.subarray(28+jsonSize);
  const uv=Buffer.alloc(36*8),pattern=[0,0,1,0,1,1,0,0,1,1,0,1];
  for(let face=0;face<6;face++)pattern.forEach((value,i)=>uv.writeFloatLE(value,face*pattern.length*4+i*4));
  const texture=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAG0lEQVR4nGPU2rXn/za2zQxM29g2M3j98mUAAEeJBxK00wmUAAAAAElFTkSuQmCC","base64");
  const data=Buffer.concat([pos,uv,texture,Buffer.alloc((4-texture.length%4)%4)]);
  doc.buffers[0].byteLength=data.length;
  doc.bufferViews.push({buffer:0,byteOffset:pos.length,byteLength:uv.length,target:34962},{buffer:0,byteOffset:pos.length+uv.length,byteLength:texture.length});
  doc.accessors.push({bufferView:1,componentType:5126,count:36,type:"VEC2",min:[0,0],max:[1,1]});
  doc.meshes[0].primitives[0].attributes.TEXCOORD_0=1;
  doc.images=[{bufferView:2,mimeType:"image/png"}];doc.textures=[{source:0}];
  doc.materials[0].pbrMetallicRoughness.baseColorFactor=[1,1,1,1];doc.materials[0].pbrMetallicRoughness.baseColorTexture={index:0};
  let json=JSON.stringify(doc);json=json.padEnd(Math.ceil(Buffer.byteLength(json)/4)*4," ");
  const chunk=(size:number,tag:string)=>{const b=Buffer.alloc(8);b.writeUInt32LE(size,0);b.write(tag,4);return b;};
  const head=Buffer.alloc(12);head.write("glTF",0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+data.length,8);
  return Buffer.concat([head,chunk(json.length,"JSON"),Buffer.from(json),chunk(data.length,"BIN\0"),data]);
}
