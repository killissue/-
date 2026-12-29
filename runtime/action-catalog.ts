import { z, type ActionsModule } from "./actions";

export function describeActions(actions: ActionsModule, schema = false, name?: string) {
  if (name !== undefined && !Object.hasOwn(actions, name)) throw new Error(`未知动作：${name}`);
  return describeSelection(actions, name === undefined ? Object.keys(actions) : [name], schema);
}

// 单动作查询是 AI 每天查参数的入口：一侧 schema 超过 8KB 时默认折叠为
// 顶层字段与子动作清单，完整契约用 --schema full 取回（零丢失、可重读）。
// describeActions 本身不变，契约快照与全目录 schema 路径不受影响。
const FOLD_BYTES = 8192;
const byteLength = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

function variantKinds(node: any): string[] {
  const variants = node?.oneOf ?? node?.anyOf ?? node?.items?.oneOf ?? node?.items?.anyOf;
  if (!Array.isArray(variants)) return [];
  return variants.map(v => v?.properties?.kind?.const).filter((k): k is string => typeof k === "string");
}

function foldSide(name: string, side: "request" | "response", schema: any) {
  const bytes = byteLength(schema);
  if (bytes <= FOLD_BYTES) return schema;
  const properties = schema?.properties ?? {};
  const fields = Object.keys(properties);
  const variants: Record<string, string[]> = {};
  for (const [field, property] of Object.entries(properties)) {
    const kinds = variantKinds(property);
    if (kinds.length) variants[field] = kinds;
  }
  const only = fields.length === 1 ? properties[fields[0]!] : undefined;
  const itemFields = only?.items?.properties ? Object.keys(only.items.properties)
    : !fields.length && schema?.items?.properties ? Object.keys(schema.items.properties) : undefined;
  const subSchema = side === "request" && (name === "applyDesignSpace" || name === "operateCreativeDraft")
    && Object.values(variants)[0]?.[0];
  return {
    folded: true, bytes,
    ...(fields.length ? { fields } : {}),
    ...(Array.isArray(schema?.required) ? { required: schema.required } : {}),
    ...(itemFields?.length ? { item_fields: itemFields } : {}),
    ...(Object.keys(variants).length ? { variants } : {}),
    read: subSchema
      ? `actions --name ${name} --schema <子动作>（如 ${subSchema}）；完整契约用 --schema full`
      : `actions --name ${name} --schema full`,
  };
}

function compactEntry(name: string, entry: Record<string, unknown>) {
  const request = foldSide(name, "request", entry["request"]);
  const response = foldSide(name, "response", entry["response"]);
  if (request === entry["request"] && response === entry["response"]) return entry;
  return {
    ...entry, request, response,
    schema_folded: true, schema_bytes: byteLength({ actions: [entry] }),
    note: `大 schema 已折叠，只留顶层字段与子动作清单；完整请求/响应契约用 actions --name ${name} --schema full 取回，不丢信息。`,
  };
}

function describeSelection(actions: ActionsModule, names: string[], schema: boolean) {
  return names.map(key => {
    const action = actions[key]!;
    const entry: Record<string, unknown> = { name: key, description: action.description };
    if (schema) {
      entry["request"] = z.toJSONSchema(action.publicRequest ?? action.request, { io: "input", unrepresentable: "any" });
      entry["response"] = z.toJSONSchema(action.response, { unrepresentable: "any" });
    }
    return entry;
  });
}

function subSchema(actions:ActionsModule,name:string,part:string){
 const action=actions[name];if(!action)throw Error("未知动作："+name);
 const [kind,phase]=part.split(".");
 const field=name==="applyDesignSpace"?"operation":name==="operateCreativeDraft"?"edit":undefined;
 if(!field)throw Error("此动作暂无子 schema；请用完整 schema");
 const request=action.publicRequest??action.request;
 if(!(request instanceof z.ZodObject))throw Error("子动作结构不可用");
 let union=request.shape[field];
 if(union instanceof z.ZodOptional)union=union.unwrap();
 if(!(union instanceof z.ZodDiscriminatedUnion))throw Error("子动作结构不可用");
 const variants=union.options.filter(v=>v instanceof z.ZodObject);
 let selected=variants.find(v=>v instanceof z.ZodObject&&v.shape.kind?.safeParse(kind).success);
 if(!(selected instanceof z.ZodObject))throw Error("未知子动作："+kind);
 const shape={id:"box",kind:"rect",name:"标题底板",x:10,y:20,w:42,h:10,rotation:0,fill:"#aabbcc",stroke:"#000000",border:false,shadow:false,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
 const sketch={title:"示例",anchor:null,aspect:"portrait",fps:24,frames:120,keyframes:[{id:"frame-0",frame:0,background:"#101820",lockBackground:false,note:"",shapes:[shape]}]};
 const drawingExample=(step:Record<string,unknown>)=>({project_id:1,expected_revision:1,actor:"ai",operation:{kind:"sketch_draw",sketch_id:"draft",session_id:"draw",step}});
 let example:unknown=kind==="put_sketch"?{project_id:1,target:"canvas",intent:"apply",edit:{kind,expected_revision:0,expected_sketch_revision:null,sketch_id:"draft",sketch}}:
 kind==="sketch_draw"?drawingExample({phase:"stroke",step_id:"step1",label:"放置底板",frame:0,shapes:[shape]}):undefined;
 if(kind==="sketch_draw"&&["shape","changes","script"].includes(phase??"")){
  const steps=selected.shape.step;
  if(!(steps instanceof z.ZodDiscriminatedUnion))throw Error("无法读取作画字段");
  const stroke=steps.options.find(v=>v instanceof z.ZodObject&&v.shape.phase?.safeParse("stroke").success);
  if(!(stroke instanceof z.ZodObject))throw Error("无法读取作画笔触");
  const fieldSchema=phase==="shape"?stroke.shape.shapes.unwrap().element:phase==="changes"?stroke.shape.updates.unwrap().element.shape.changes:stroke.shape.motion_scripts.unwrap().element;
  const fieldExample=phase==="shape"?shape:phase==="changes"?{x:15,fill:"#77aaee"}:{id:"fade1",anchor_id:"frame-0",targets:["box"],effect:"fade",params:{curve:0,start:0,gap:2,duration:18,direction:"forward",on:true}};
  return {actions:[{name,part,description:"作画字段子 schema；坐标百分比，时间以帧表示，锚点为关键帧 ID。",request:z.toJSONSchema(fieldSchema,{io:"input",unrepresentable:"any"}),example:fieldExample}]};
 }
 if(kind==="put_sketch"&&phase==="workspace"){
  return {actions:[{name,part,description:"画板位置与其他可编辑稿纸",request:z.toJSONSchema(selected.shape.sketch.shape.workspace.unwrap(),{io:"input",unrepresentable:"any"})}]};
 }
 if(kind==="put_sketch"&&["text_layouts","chart_layouts","group_layouts"].includes(phase??"")){
  const detail=selected.shape[phase!];if(!detail)throw Error("当前版本未登记此排版字段");
  const fieldExample=phase==="group_layouts"?[{frame_id:"frame-0",group_id:"objects",targets:["box","title"],at:{x:50,y:50}}]:phase==="text_layouts"?[{frame_id:"frame-0",layout:{text:"示例",region:{x:10,y:10,w:80,h:15},idPrefix:"title",mode:"glyphs",align:"center",fill:"#ffffff"}}]:
   [{frame_id:"frame-0",layout:{idPrefix:"sales",region:{x:10,y:30,w:80,h:60},data:[{label:"A",value:3},{label:"B",value:5}]}}];
  return {actions:[{name,part,description:"整稿声明式排版字段；生成常规可编辑形状，原子提交。",request:z.toJSONSchema(detail,{io:"input",unrepresentable:"any"}),example:fieldExample}]};
 }
 if(phase){
  const steps=selected.shape.step;
  if(!(steps instanceof z.ZodDiscriminatedUnion))throw Error("此子动作无阶段");
  const chosen=steps.options.find(v=>v instanceof z.ZodObject&&v.shape.phase?.safeParse(phase).success);
  if(!chosen)throw Error("未知子阶段："+phase);
  selected=selected.safeExtend({step:chosen});
  if(kind==="sketch_draw"&&phase!=="stroke")example=drawingExample(phase==="begin"?{phase,title:"新稿",aspect:"portrait",fps:24,frames:120}:{phase});
 }
 const narrowed=request.safeExtend({[field]:selected});
 const requestSchema=z.toJSONSchema(narrowed,{io:"input",unrepresentable:"any"});
 // Large repeated element structures are exposed on demand, not silently
 // dropped. JSON Schema refs identify the exact sub-schema in this catalog.
 const ref=(part:string)=>({$ref:"/api/actions?schema=1&name=applyDesignSpace&part=sketch_draw."+part+"#/actions/0/request"});
 function splitFields(node:unknown){
  if(!node||typeof node!=="object")return;
  if(Array.isArray(node)){node.forEach(splitFields);return;}
  const obj=node as Record<string,any>,p=obj.properties;
  if(p?.shapes?.items)p.shapes.items=ref("shape");
  if(p?.motion_scripts?.items)p.motion_scripts.items=ref("script");
  if(p?.updates?.items?.properties?.changes)p.updates.items.properties.changes=ref("changes");
  if(p?.workspace&&kind==="put_sketch")p.workspace={$ref:"/api/actions?schema=1&name=operateCreativeDraft&part=put_sketch.workspace#/actions/0/request"};
  for(const name of ["text_layouts","chart_layouts","group_layouts"])if(p?.[name])p[name]={$ref:`/api/actions?schema=1&name=operateCreativeDraft&part=put_sketch.${name}#/actions/0/request`};
  for(const val of Object.values(obj))splitFields(val);
 }
 if(kind==="sketch_draw"||kind==="put_sketch")splitFields(requestSchema);
 const next=kind==="sketch_draw"&&!phase?["begin","stroke","finish","stop"].map(p=>`actions --name applyDesignSpace --schema sketch_draw.${p}`):undefined;
 return {actions:[{name,description:action.description,part,request:requestSchema,...(example?{example}:{}),...(!next?{}:{next}),response_note:"响应契约不变；需要完整响应 schema 时省略子动作名。AI 大批量整稿用 operateCreativeDraft --schema put_sketch，按需读取图像和量尺。",...((kind==="sketch_draw"||kind==="put_sketch")?{field_schemas:[...["shape","changes","script"].map(p=>`actions --name applyDesignSpace --schema sketch_draw.${p}`),...(kind==="put_sketch"?["workspace","text_layouts","chart_layouts","group_layouts"].map(p=>`actions --name operateCreativeDraft --schema put_sketch.${p}`):[])]}:{})}]};
}

function pageNumber(params: URLSearchParams, key: "limit" | "offset") {
  const value = params.get(key);
  if (value === null) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || (key === "limit" && (n < 1 || n > 100)))
    throw new Error(key === "limit" ? "limit 需要 1..100 的整数" : "offset 需要非负安全整数");
  return n;
}

export function readActionCatalog(actions: ActionsModule, groups: Record<string, ActionsModule>, params: URLSearchParams) {
  const schema = params.has("schema");
  const name = params.get("name") ?? undefined;
  const group = params.get("group");
  const paged = params.has("offset") || params.has("limit");
  const part=params.get("part");
  if(part!==null){if(!schema||!name||group!==null||paged||params.has("groups")||params.getAll("part").length!==1)throw Error("子 schema 需指定单个动作与 schema");if(part==="full")return {actions:describeActions(actions,true,name)};return subSchema(actions,name,part);}
  for (const key of ["group", "groups", "offset", "limit"]) {
    if (params.getAll(key).length > 1) throw new Error(`重复的动作目录参数：${key}`);
  }
  if (params.has("groups")) {
    if (schema || name !== undefined || group !== null || paged) throw new Error("groups 仅用于列出动作组");
    return { groups: Object.entries(groups).map(([name, mod]) => ({ name, count: Object.keys(mod).length })) };
  }
  if (group === null && !paged) {
    if (schema && name !== undefined)
      return { actions: [compactEntry(name, describeActions(actions, true, name)[0]!)] };
    return { actions: describeActions(actions, schema, name) };
  }
  if (name !== undefined) throw new Error("name 不能与分组或分页混用");
  if (group !== null && !Object.hasOwn(groups, group)) throw new Error(`未知动作组：${group}，请用 actions --groups 查看`);
  const offset = pageNumber(params, "offset") ?? 0;
  const limit = pageNumber(params, "limit");
  // 分组仅用于筛选。保持公开动作表的顺序和包装，在切页后才生成 schema。
  const names = Object.keys(actions).filter(key => group === null || Object.hasOwn(groups[group]!, key));
  const page = names.slice(offset, limit === undefined ? undefined : offset + limit);
  const end = offset + page.length;
  return {
    ...(group === null ? {} : { group }),
    total: names.length, offset, nextOffset: end < names.length ? end : null,
    actions: describeSelection(actions, page, schema),
  };
}
