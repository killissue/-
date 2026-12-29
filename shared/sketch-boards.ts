import type {SketchDocument as Doc,SketchShape as Layer} from "./design-sketch";

type Board=NonNullable<Doc["workspace"]>["others"][number];
export function boards({workspace,...paper}:Doc):Board[]{
 const {others,...at}=workspace??{id:"root",x:0,y:0,others:[]};
 return [{...at,paper},...others];
}
function pack(all:Board[]):Doc{
 const {paper,...at}=all[0]!,others=all.slice(1);
 return {...paper,workspace:{...at,others}};
}
export function activate(doc:Doc,id:string){
 const all=boards(doc),found=all.find(b=>b.id===id);
 if(!found)return doc;
 return pack([found,...all.filter(b=>b.id!==id)]);
}
export function removeActive(doc:Doc){
 const rest=boards(doc).slice(1);
 return rest.length?propagate(pack(rest)):doc;
}
export function place(doc:Doc,id:string,x:number,y:number){
 return pack(boards(doc).map(b=>b.id===id?{...b,x,y}:b));
}
export function addBoard(doc:Doc,id:string,mode:"blank"|"copy"|"linked"){
 const all=boards(doc),source=all[0]!,p=source.paper;
 const title=(mode==="blank"?"新画板":p.title.slice(0,64)+(mode==="copy"?" · 副本":" · 联动"))+" "+(all.length+1);
 const paper=mode==="blank"?{title,anchor:null,aspect:p.aspect,fps:p.fps,frames:p.frames,
  keyframes:[{id,frame:0,background:p.keyframes[0]!.background,lockBackground:false,note:"",shapes:[]}]}:
 {...p,title,keyframes:p.keyframes.map(f=>({...f,shapes:f.shapes.map(s=>({...s,
  instance:mode==="copy"?undefined:s.instance??{board:source.id,frame:f.id,layer:s.id}}))}))};
 return pack([{id,x:Math.max(...all.map(b=>b.x))+1120,y:source.y,paper},...all]);
}
export function groupSelection(layers:Layer[],ids:string[],group?:string){
 const selected=new Set(ids);
 const paths=new Set(layers.filter(s=>selected.has(s.id)).map(s=>s.groups?.[0]).filter(Boolean));
 return layers.map(s=>{
  if(!selected.has(s.id)&&!(s.groups&&paths.has(s.groups[0])))return s;
  const groups=group?[group,...s.groups??[]]:s.groups?.slice(1);
  if(groups&&groups.length>8)throw Error("编组最多嵌套 8 层");
  return {...s,groups:groups?.length?groups:undefined};
 });
}
const attributes=["fill","stroke","border","opacity","shadow","cast","surface","rough","text","font","fontSize","fontWeight","letterSpacing","textAlign","vector","image","ink","primitive"] as const;
const layerKey=(board:string,frame:string,layer:string)=>JSON.stringify([board,frame,layer]);
function index(doc:Doc){
 const map=new Map<string,Layer>();
 for(const b of boards(doc))for(const f of b.paper.keyframes)for(const s of f.shapes)
  if(!s.instance)map.set(layerKey(b.id,f.id,s.id),s);
 return map;
}
// Propagate only master edits. A restored snapshot already contains its own instance overrides.
export function propagate(doc:Doc,old?:Doc):Doc{
 if(!doc.workspace&&!doc.keyframes.some(f=>f.shapes.some(s=>s.instance)))return doc;
 const before=old&&index(old),after=index(doc);
 let changed=false;
 const all=boards(doc).map(b=>({...b,paper:{...b.paper,keyframes:b.paper.keyframes.map(f=>({...f,shapes:f.shapes.map(s=>{
  if(!s.instance)return s;
  const {board,frame,layer}=s.instance,key=layerKey(board,frame,layer);
  const master=after.get(key),prior=before?.get(key);
  if(!master||master.kind!==s.kind){changed=true;return {...s,instance:undefined}}
  if(!prior||prior===master||s.locks.color)return s;
  const copy={...s};
  for(const attr of attributes)if(JSON.stringify(master[attr])!==JSON.stringify(prior[attr])){
   if(s.locks.position&&["fontSize","letterSpacing","textAlign","primitive","ink","vector"].includes(attr))continue;
   changed=true;Object.assign(copy,{[attr]:master[attr]});
  }
  if(copy.image&&copy.image!==s.image){copy.vector=undefined;copy.rough=undefined}
  if(copy.vector&&copy.vector!==s.vector){copy.image=undefined;copy.rough=undefined}
  if(copy.rough&&copy.rough!==s.rough){copy.image=undefined;copy.vector=undefined;copy.ink=undefined}
  if(copy.ink&&copy.ink!==s.ink)copy.rough=undefined;
  return copy;
 })}))}}));
 return changed?pack(all):doc;
}

export function linkedPreview(doc:Doc,frame:Doc["keyframes"][number]){
 if(!frame.shapes.some(s=>s.instance))return frame;
 const i=doc.keyframes.findIndex(f=>f.id===frame.id);
 if(i<0)return frame;
 const keyframes=doc.keyframes.slice();
 keyframes[i]=frame;
 return propagate({...doc,keyframes},doc).keyframes[i]!;
}
