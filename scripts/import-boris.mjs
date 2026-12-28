import {readFileSync} from "node:fs";
import {readModel,borisModels} from "./local-models.mjs";
const url=new URL("../library/guides/design-assets/catalog.json",import.meta.url);
const existing=new Map(JSON.parse(readFileSync(url)).resources.map(x=>[x.id,x]));
const models=borisModels();
let saved=0;
for(const {id,keywords} of models){
  const key="local-"+id;
  const {resource:m}=readModel(id,3);
  if(existing.has(key)){
    if(!existing.get(key).files?.some(f=>"sha256:"+f.model?.sha256===m.hash))throw Error("ID conflict "+key);
    continue;
  }
  const entry={kind:"model",storage:"long_term",title:m.title,author:m.author||"Boris 3D",
    summary:m.summary+" · "+(m.poly_count??"—")+" 面",keywords,source:"Boris 3D · "+id,
    note:[m.credit,m.licence,m.source_url].filter(Boolean).join(" · ")};
  const args={catalog:"design-assets",id:key,expected:null,entry,files:[{role:"file",name:"model.glb",label:"GLB",data_base64:readFileSync(m.file).toString("base64")}]};
  for(let attempt=0;;attempt++){
    const res=await fetch("http://127.0.0.1:18735/actions",{method:"POST",redirect:"error",headers:await (await import("./lib/control-auth.mjs")).controlAuthHeaders("http://127.0.0.1:18735",{"Content-Type":"application/json"}),body:JSON.stringify({action:"saveDesignResource",args})});
    const reply=await res.json();
    if(reply.ok)break;
    if(attempt>=6||!/EPERM.*rename/.test(reply.error))throw Error(key+" "+JSON.stringify(reply).slice(0,300));
    await new Promise(done=>setTimeout(done,300*(attempt+1)));
  }
  if(++saved%100===0)console.log(saved);
}
console.log({saved,total:models.length});
