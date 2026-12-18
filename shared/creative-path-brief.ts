import {z} from "zod";

const key=z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
export const creativePathRelationLabels={related:"关联",supports:"支持",merges:"合并为",borrows:"借用",requires:"先做"} as const;
export const creativePathStampLabels={script:"文案",reverse:"逆向",studio:"3D",music:"音乐"} as const;
export const creativePathAssetRefSchema=z.strictObject({
  id:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().trim().min(1).max(240).regex(/^[^\x00-\x1f\x7f/\\]+$/),
  mime:z.string().regex(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/).max(100),size:z.number().int().positive().max(15*1024*1024),
  locator:z.string().trim().max(120).optional(),
});
const stamps=z.array(z.strictObject({
  kind:z.enum(["script","reverse","studio","music"]),note:z.string().max(300),
})).max(4).refine(value=>new Set(value.map(stamp=>stamp.kind)).size===value.length,"同一张纸或资料叠的印章不能重复。").optional();
export const creativePathMaxCoordinate=4096;
const position=z.strictObject({
  x:z.number().int().min(0).max(creativePathMaxCoordinate),
  y:z.number().int().min(0).max(creativePathMaxCoordinate),
}).optional();
export const creativePathBoardSchema=z.strictObject({
  name:z.string().max(160),
  cards:z.array(z.strictObject({
    id:key,title:z.string().trim().min(1).max(40),body:z.string().max(2000),tone:z.enum(["pale","ochre","sage"]),
    asset:creativePathAssetRefSchema.optional(),stamps,position,
  })).min(1).max(24),
  bundles:z.array(z.strictObject({
    id:key,title:z.string().trim().min(1).max(40),cardIds:z.array(key).min(2).max(24),stamps,position,
  })).max(12).optional(),
  links:z.array(z.strictObject({
    a:key,b:key,kind:z.enum(["related","supports","merges","borrows","requires"]).optional(),note:z.string().max(240).optional(),
  })).max(132),
}).superRefine((board,ctx)=>{
  const issue=(path:string[],message:string)=>ctx.addIssue({code:"custom",path,message});
  const cards=new Set(board.cards.map(card=>card.id));
  if(cards.size!==board.cards.length)issue(["cards"],"纸片标识必须唯一。");
  const ids=new Set(cards);
  const clipped=new Set<string>();
  for(const bundle of board.bundles??[]){
    if(ids.has(bundle.id))issue(["bundles"],"回形针和纸片标识不能重复。");
    ids.add(bundle.id);
    for(const cardId of bundle.cardIds){
      if(!cards.has(cardId)||clipped.has(cardId))issue(["bundles"],"只能夹现有纸片，同一张纸不能夹进两叠。");
      clipped.add(cardId);
    }
  }
  const edges=new Set<string>(),requirements=new Map<string,string[]>();
  for(const link of board.links){
    const linkKey=[link.a,link.b].sort().join(":");
    if(link.a===link.b||!ids.has(link.a)||!ids.has(link.b)||edges.has(linkKey))
      issue(["links"],"连线不能重复、自连或指向不存在的纸片或资料叠。");
    edges.add(linkKey);
    if(link.kind==="requires"){
      if(!link.note?.trim())issue(["links"],"「先做」线必须写明要等的产物。");
      const members=board.bundles?.find(bundle=>bundle.id===link.b)?.cardIds??[];
      requirements.set(link.a,[...(requirements.get(link.a)??[]),link.b,...members.filter(id=>id!==link.a&&board.cards.find(c=>c.id===id)?.stamps?.length)]);
    }
  }
  const visited=new Set<string>(),visiting=new Set<string>();
  const cycle=(id:string):boolean=>{
    if(visiting.has(id))return true;
    if(visited.has(id))return false;
    visiting.add(id);
    for(const next of requirements.get(id)??[])if(cycle(next))return true;
    visiting.delete(id);visited.add(id);return false;
  };
  if([...requirements.keys()].some(cycle))issue(["links"],"「先做」线不能互相等待形成闭环。");
});
export type CreativePathBoardData=z.infer<typeof creativePathBoardSchema>;
export const creativePathStatusSchema=z.enum(["waiting","started"]);
export const creativePathRoleSchema=z.enum(["creative","reverse"]);
export type CreativePathRole=z.infer<typeof creativePathRoleSchema>;
export const creativePathOutputSchema=z.strictObject({
  source:key,output:z.string().trim().min(1).max(240),asset:creativePathAssetRefSchema,
});
export const creativePathOutputsSchema=z.array(creativePathOutputSchema).max(132);
