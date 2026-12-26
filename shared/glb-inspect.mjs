// Shared envelope + embedded mesh validation for the resource library and production evidence.
// A structural check does not establish render quality, material accuracy, or a complete simulation.
const MiB=1024*1024;
const u32=(bytes,offset)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(offset,true);
const ascii=(bytes,a,b)=>String.fromCharCode(...bytes.subarray(a,b));
const int=n=>typeof n==="number"&&Number.isSafeInteger(n)&&n>=0;

/** @param {Uint8Array} header @param {Uint8Array} json @param {Uint8Array} binary @param {number} size */
export function inspectGlbParts(header,json,binary,size) {
  if(size<32||header.length!==20)throw Error("GLB 数据不完整");
  const n=u32(header,12);
  if(ascii(header,0,4)!=="glTF"||u32(header,4)!==2||u32(header,8)!==size||
    ascii(header,16,20)!=="JSON"||!n||n%4||n>MiB||json.length!==n||binary.length!==8||n+28>size)
    throw Error("无效的 GLB 2.0 网格");
  let doc;
  try{doc=JSON.parse(new TextDecoder().decode(json));}catch{throw Error("GLB JSON 不完整");}
  const dataLen=u32(binary,0);
  if(ascii(binary,4,8)!=="BIN\0"||!dataLen||dataLen%4||n+28+dataLen!==size||
    doc?.buffers?.length!==1||doc.buffers[0].uri!==undefined||doc.asset?.version!=="2.0"||
    !int(doc.buffers[0].byteLength)||doc.buffers[0].byteLength>dataLen||
    (doc.images??[]).some(image=>image.uri!==undefined&&!(typeof image.uri==="string"&&image.uri.startsWith("data:"))))
    throw Error("GLB 应含完整内嵌网格和贴图，不支持外部文件");
  const meshes=Array.isArray(doc.meshes)?doc.meshes:[];
  const hasMesh=meshes.some(mesh=>Array.isArray(mesh?.primitives)&&mesh.primitives.some(primitive=>{
    const ix=primitive?.attributes?.POSITION;
    const ac=int(ix)&&doc.accessors?.[ix];
    const view=ac&&int(ac.bufferView)&&doc.bufferViews?.[ac.bufferView];
    const quantized=Array.isArray(doc.extensionsRequired)&&doc.extensionsRequired.includes("KHR_mesh_quantization");
    const component=ac?.componentType;
    const width=component===5126?12:!quantized?0:
      [5120,5121].includes(component)?3:[5122,5123].includes(component)?6:0;
    const a=ac?.byteOffset??0,v=view?.byteOffset??0,b=view?.byteLength,stride=view?.byteStride??width;
    return ac?.type==="VEC3"&&width>0&&!ac.sparse&&int(ac.count)&&ac.count>=3&&
      view?.buffer===0&&int(a)&&int(v)&&int(b)&&int(stride)&&stride>=width&&
      v+b<=dataLen&&a+(ac.count-1)*stride+width<=b;
  }));
  if(!hasMesh)throw Error("GLB 缺少有效网格顶点（当前支持内嵌普通网格）");
  return {meshes:meshes.length,nodes:Array.isArray(doc.nodes)?doc.nodes.length:0};
}

/** @param {Uint8Array} bytes */
export function inspectGlbBuffer(bytes) {
  if(bytes.length<32)throw Error("GLB 数据不完整");
  const n=u32(bytes,12);
  if(!n||n>MiB||n+28>bytes.length)throw Error("无效的 GLB 网格");
  return inspectGlbParts(bytes.subarray(0,20),bytes.subarray(20,20+n),bytes.subarray(20+n,28+n),bytes.length);
}
