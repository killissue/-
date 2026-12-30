import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {api} from "./api";
import {usePreferences,usePreferenceMutation} from "./preferences";
import {manuscriptSkill} from "../../shared/skill-kind";
import {Field,Select,TextInput,TextArea,PrimaryButton,useInvalidate} from "./app/shared";
import {SEMANTIC_STAGES,SEMANTIC_STAGE_LABELS,type SemanticCategory,type SemanticStage,type WritingSkill} from "../../shared/semantic-categories";
import {FILM_TYPES} from "../../shared/film-types";

export function SemanticManagementPanel(){
 const [open,setOpen]=useState(false);
 return <section className="dashboard-card" aria-label="语义管理">
  <details open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
   <summary className="cursor-pointer font-semibold">语义管理 · 项目类别与写稿技能</summary>
   {open&&<SemanticEditor/>}
  </details>
 </section>;
}
function ExistingWritingSkill(){
 const {preferences}=usePreferences(),change=usePreferenceMutation();
 const query=useQuery({queryKey:["semantic-existing-writing-skills"],queryFn:()=>api.listCapabilities({})});
 return <div className="grid gap-1 rounded border p-2" style={{borderColor:"var(--border)"}}>
  <Field label="已登记 Skill · 默认初稿"><Select aria-label="默认初稿 Skill" value={preferences.default_rewrite_skill??""} disabled={query.isPending||change.isPending} onChange={e=>change.mutate({default_rewrite_skill:e.target.value||null})}>
   <option value="">不指定</option>{query.data?.capabilities.filter(manuscriptSkill).map(v=><option key={v.slug} value={v.slug}>{v.name}</option>)}
  </Select></Field>
  <p className="text-xs" style={{color:"var(--dim)"}}>复用现有能力登记。若选定类别并启用了其专属写稿方法，优先使用该类别的方法；未绑定则沿用这里的默认 Skill。</p>
  {change.isError&&<p role="alert">{String(change.error)}</p>}
 </div>;
}
function SemanticEditor(){
 const invalidate=useInvalidate(),qc=useQueryClient();
 const q=useQuery({queryKey:["semantic-catalog"],queryFn:()=>api.getSemanticCatalog({})});
 const [view,setView]=useState<"category"|"skill">("category");
 const [category,setCategory]=useState<SemanticCategory|null>(null);
 const [skill,setSkill]=useState<WritingSkill|null>(null);
 const [newCategory,setNewCategory]=useState(false);
 const [stage,setStage]=useState<SemanticStage>("script");
 const [notice,setNotice]=useState("");
 const [editingRevision,setEditingRevision]=useState(0);
 const saved=()=>{setNotice("已保存；新项目上下文和新执行单生效，已冻结的执行单不改。");invalidate();void q.refetch();};
 const saveC=useMutation({mutationFn:(c:SemanticCategory)=>api.saveSemanticCategory({expected_revision:editingRevision,category:c}),
  onSuccess:r=>{qc.setQueryData(["semantic-catalog"],(old:Awaited<ReturnType<typeof api.getSemanticCatalog>>|undefined)=>old?{...old,revision:r.revision,categories:[...old.categories.filter(c=>c.id!==r.category.id),r.category]}:old);setCategory(r.category);setNewCategory(false);setEditingRevision(r.revision);saved()},onError:e=>setNotice(String(e))});
 const saveS=useMutation({mutationFn:(s:WritingSkill)=>api.saveWritingSkill({expected_revision:editingRevision,skill:s}),
  onSuccess:r=>{qc.setQueryData(["semantic-catalog"],(old:Awaited<ReturnType<typeof api.getSemanticCatalog>>|undefined)=>old?{...old,revision:r.revision,writing_skills:[...old.writing_skills.filter(s=>s.id!==r.skill.id),r.skill]}:old);setSkill(r.skill);setEditingRevision(r.revision);saved()},onError:e=>setNotice(String(e))});
 const data=q.data,busy=saveC.isPending||saveS.isPending;
 const c=(patch:Partial<SemanticCategory>)=>setCategory(old=>old?{...old,...patch}:old);
 const s=(patch:Partial<WritingSkill>)=>setSkill(old=>old?{...old,...patch}:old);
 function loadCategory(id:string){
  setNotice("");setEditingRevision(data?.revision??0);setNewCategory(id==="new");
  setCategory(id==="new"?{id:"custom-"+crypto.randomUUID().slice(-12),label:"",base_type:"other",description:"",general_prompt:"",stage_prompts:{},writing_skill_ids:[],enabled:true}:data?.categories.find(c=>c.id===id)??null);
 }
 function loadSkill(id:string){
  setNotice("");setEditingRevision(data?.revision??0);
  setSkill(id==="new"?{id:"writing-"+crypto.randomUUID().slice(-12),label:"",prompt:"",enabled:true}:data?.writing_skills.find(s=>s.id===id)??null);
 }
 return <div className="mt-3 grid gap-3 text-sm">
  <p style={{color:"var(--dim)"}}>在调试模式维护语义。属于类别的提示词按阶段读取，写稿技能仅在写稿阶段注入。用户明确要求与全局底线优先，不强制采用固定流程。</p>
  <div className="desk-switch" role="group" aria-label="语义管理分类">
   <button type="button" className="app-button" aria-pressed={view==="category"} onClick={()=>{setView("category");setCategory(null);setNotice("")}}>项目类别</button>
   <button type="button" className="app-button" aria-pressed={view==="skill"} onClick={()=>{setView("skill");setSkill(null);setNotice("")}}>写稿技能</button>
  </div>
  {q.isPending?<p>正在读取语义库…</p>:q.isError?<p role="alert">读取失败：{String(q.error)}</p>:view==="category"?<>
   <Field label="选择项目类别"><Select aria-label="管理项目类别" disabled={busy} value={newCategory?"new":category?.id??""} onChange={e=>loadCategory(e.target.value)}>
    <option value="">请选择类别</option><option value="new">＋ 新建类别</option>
    {data?.categories.map(v=><option value={v.id} key={v.id}>{v.label}{!v.enabled?"（停用）":""}</option>)}</Select></Field>
   {category&&<div className="grid gap-2">
    <div className="grid gap-2 sm:grid-cols-2">
     <Field label="类别名称"><TextInput aria-label="类别名称" value={category.label} maxLength={60} disabled={busy||!category.id.startsWith("custom-")} onChange={e=>c({label:e.target.value})}/></Field>
     <Field label="基础片型（兼容原推荐，创建后固定）"><Select aria-label="基础片型" value={category.base_type} disabled={busy||!newCategory} onChange={e=>c({base_type:e.target.value as SemanticCategory["base_type"]})}>{FILM_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
    </div>
    <Field label="类别说明"><TextInput aria-label="类别说明" maxLength={240} value={category.description} onChange={e=>c({description:e.target.value})}/></Field>
    <Field label="类别总提示"><TextArea aria-label="类别总提示" rows={4} maxLength={1600} value={category.general_prompt} onChange={e=>c({general_prompt:e.target.value})}/></Field>
    <div className="grid gap-2 sm:grid-cols-[10rem_1fr]">
     <Field label="阶段"><Select aria-label="提示词阶段" value={stage} onChange={e=>setStage(e.target.value as SemanticStage)}>{SEMANTIC_STAGES.map(st=><option key={st} value={st}>{SEMANTIC_STAGE_LABELS[st]}</option>)}</Select></Field>
     <Field label="阶段提示词"><TextArea aria-label="阶段提示词" rows={3} maxLength={700} value={category.stage_prompts[stage]??""} onChange={e=>c({stage_prompts:{...category.stage_prompts,[stage]:e.target.value}})}/></Field>
    </div>
    <fieldset><legend>绑定写稿技能（最多 3 个，留空自主写作）</legend>
     <div className="flex flex-wrap gap-2">{data?.writing_skills.map(v=>{
      const checked=category.writing_skill_ids.includes(v.id);
      return <label key={v.id} className="inline-flex items-center gap-1 rounded border px-2 py-1" style={{borderColor:"var(--border)"}}><input type="checkbox" checked={checked} disabled={busy||(!checked&&(!v.enabled||category.writing_skill_ids.length>=3))} onChange={e=>c({writing_skill_ids:e.target.checked?[...category.writing_skill_ids,v.id]:category.writing_skill_ids.filter(id=>id!==v.id)})}/>{v.label}{!v.enabled?"（停用）":""}</label>
     })}{!data?.writing_skills.length&&<p style={{color:"var(--dim)"}}>尚未登记。可先在写稿技能页签创建。</p>}</div>
    </fieldset>
    {category.id.startsWith("custom-")&&<label><input type="checkbox" checked={category.enabled} onChange={e=>c({enabled:e.target.checked})}/> 可用于新项目</label>}
    <div><PrimaryButton disabled={busy||!category.label.trim()} onClick={()=>saveC.mutate(category)}>保存类别</PrimaryButton></div>
   </div>}
  </>:<>
   <ExistingWritingSkill/>
   <Field label="选择类别专属写稿方法"><Select aria-label="管理写稿技能" value={skill?.id??""} disabled={busy} onChange={e=>loadSkill(e.target.value)}><option value="">请选择技能</option><option value="new">＋ 新建写稿技能</option>{skill&&!data?.writing_skills.some(v=>v.id===skill.id)&&<option value={skill.id}>新技能草稿</option>}{data?.writing_skills.map(v=><option key={v.id} value={v.id}>{v.label}{!v.enabled?"（停用）":""}</option>)}</Select></Field>
   {skill&&<><Field label="技能名称"><TextInput aria-label="写稿技能名称" value={skill.label} maxLength={60} onChange={e=>s({label:e.target.value})}/></Field><Field label="写稿指导（文字方法，不执行代码）"><TextArea aria-label="写稿技能提示" rows={6} maxLength={1200} value={skill.prompt} onChange={e=>s({prompt:e.target.value})}/></Field>
    <label><input type="checkbox" checked={skill.enabled} onChange={e=>s({enabled:e.target.checked})}/> 启用</label>
    <div><PrimaryButton disabled={busy||!skill.label.trim()||!skill.prompt.trim()} onClick={()=>saveS.mutate(skill)}>保存写稿技能</PrimaryButton></div></>}
  </>}
  {notice&&<p role="status">{notice}</p>}
 </div>;
}
