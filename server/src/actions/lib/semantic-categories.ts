import {eq} from "drizzle-orm";
import type {Ctx} from "../../../../runtime/actions";
import * as schema from "../../schema";
import {emptySemanticRegistry,semanticRegistryKey,semanticRegistrySchema,semanticSnapshot,type SemanticRegistry} from "../../../../shared/semantic-categories";
import {parsePreferences} from "../../../../shared/preferences";
import {BusinessError} from "./audit";

export function readSemanticRegistry(ctx:Ctx):SemanticRegistry{
 const db=ctx.db<typeof schema>();
 const row=db.select().from(schema.settings).where(eq(schema.settings.key,semanticRegistryKey)).get();
 return row?semanticRegistrySchema.parse(JSON.parse(row.value)):emptySemanticRegistry;
}
export function readProjectSemantic(ctx:Ctx,p:{filmType:string;semanticCategoryId?:string}){
 return semanticSnapshot(readSemanticRegistry(ctx),p.filmType,p.semanticCategoryId);
}
export function requireSemanticDebug(ctx:Ctx){
 const db=ctx.db<typeof schema>();
 const row=db.select().from(schema.settings).where(eq(schema.settings.key,"app_preferences")).get();
 if(parsePreferences(row?.value).default_run_intent!=="pretrain")throw new BusinessError("请切换到调试模式后管理语义类别与写稿技能");
}
export function updateSemanticRegistry(ctx:Ctx,expected:number,change:(old:SemanticRegistry)=>SemanticRegistry){
 requireSemanticDebug(ctx);
 const db=ctx.db<typeof schema>();
 // synchronous compare-and-write: no asynchronous yield between reading revision and persisting.
 const old=readSemanticRegistry(ctx);
 if(old.revision!==expected)throw new BusinessError("语义库已更新，请刷新后重新编辑");
 const next=semanticRegistrySchema.parse({...change(old),revision:old.revision+1});
 db.insert(schema.settings).values({key:semanticRegistryKey,value:JSON.stringify(next)}).onConflictDoUpdate({target:schema.settings.key,set:{value:JSON.stringify(next)}}).run();
 ctx.invalidateQueries();
 return next;
}
