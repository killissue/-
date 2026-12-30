import {useState} from "react";
import {useMutation,useQuery} from "@tanstack/react-query";
import {api} from "../api";
import {GhostButton,PrimaryButton,Select,TextArea,TextInput,useInvalidate} from "../app/shared";
import {builtinCategory,inheritedPrompt,semanticStages,stageNames,type Category,type SemanticStage} from "../../../shared/semantic-category";
import {semanticStageHint} from "../../../shared/film-type-stage-hints.mjs";
import {FILM_TYPES,filmTypeSchema} from "../../../shared/film-types";
import {manuscriptSkill} from "../../../shared/skill-kind";

export default function SemanticManager(){
  const [open,setOpen]=useState(false);
  return <details className="mb-3 rounded-lg border p-3 text-sm" style={{borderColor:"var(--border)"}}
    onToggle={e=>{if(e.currentTarget.open)setOpen(true)}}>
    <summary className="cursor-pointer font-semibold">语义管理 · 项目类别与写稿技能</summary>
    {open && <Manager />}
  </details>;
}

function Manager(){
  const invalidate=useInvalidate();
  const catalog=useQuery({queryKey:["semantic-categories"],queryFn:()=>api.getSemanticCategories({})});
  const library=useQuery({queryKey:["semantic-writing-skills"],queryFn:()=>api.listCapabilities({})});
  const [draft,setDraft]=useState<Category>();
  const [stage,setStage]=useState<SemanticStage>("script");
  const [message,setMessage]=useState("");
  const [dirty,setDirty]=useState(false);
  const save=useMutation({
    mutationFn:async(value:Category)=>{
      const {id,revision,...category}=value;
      return api.saveSemanticCategory({...(id?{id}:{}),expected_revision:revision,category});
    },
    onSuccess:({category})=>{
      setDraft(category);setDirty(false);setMessage("已保存 · 第 "+category.revision+" 版");
      invalidate();
    },
  });
  const rows=catalog.data?.categories??[];
  const item=draft??rows.find(c=>c.id==="explainer")??rows[0];
  if(catalog.isError)return <p role="alert">{String(catalog.error)}</p>;
  if(!item)return <p role="status">正在读取类别…</p>;
  const skills=library.data?.capabilities.filter(manuscriptSkill)??[];
  const builtin=FILM_TYPES.some(t=>t.id===item.id);
  const value=item;
  function change(patch:Partial<Category>){
    setDraft({...value,...patch});setDirty(true);setMessage("");save.reset();
  }
  function pick(id:string){
    if(dirty&&!window.confirm("放弃本次尚未保存的修改？"))return;
    setDraft(id?rows.find(c=>c.id===id):{...builtinCategory(value.base),id:"",name:""});
    setMessage("");save.reset();setDirty(false);
  }
  const original=inheritedPrompt(item.base,stage);
  const active=skills.find(s=>s.slug===item.skill);
  return <fieldset disabled={save.isPending} className="mt-3 grid gap-3" style={{minWidth:0}}>
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="管理项目类别" value={item.id} onChange={e=>pick(e.target.value)}>
        {!item.id && <option value="">新类别</option>}
        {rows.map(c=><option key={c.id} value={c.id}>{c.name}{c.archived?" · 已停用":""}</option>)}
      </Select>
      <GhostButton onClick={()=>pick("")}>＋ 新建类别</GhostButton>
    </div>
    {!builtin && <div className="flex flex-wrap items-center gap-2">
      <TextInput aria-label="类别名称" placeholder="类别名称" maxLength={48} value={item.name} onChange={e=>change({name:e.target.value})}/>
      <label>继承片种 <Select aria-label="继承片种" value={item.base} disabled={!!item.id}
        onChange={e=>change({base:filmTypeSchema.parse(e.target.value)})}>
        {FILM_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
      </Select></label>
      {item.id && <label><input type="checkbox" checked={item.archived} onChange={e=>change({archived:e.target.checked})}/> 停用，已有项目回到基础片种</label>}
    </div>}
    <label>类别通用提示词
      <TextArea rows={2} aria-label="类别通用提示词" maxLength={800} value={item.prompt}
        placeholder="适用于该类别的所有阶段，选填" onChange={e=>change({prompt:e.target.value})}/>
    </label>
    <div className="flex flex-wrap gap-2">
      {semanticStages.map(s=><button type="button" key={s} aria-pressed={stage===s}
        className="app-button" style={stage===s?{borderColor:"var(--accent)",color:"var(--accent)"}:undefined}
        onClick={()=>setStage(s)}>{stageNames[s]}{item.prompts[s]!==undefined?" ·":""}</button>)}
    </div>
    <label>{stageNames[stage]}提示词
      <TextArea rows={3} aria-label="阶段提示词" maxLength={600} value={item.prompts[stage]??original}
        onChange={e=>change({prompts:{...item.prompts,[stage]:e.target.value}})}/>
    </label>
    <div><GhostButton disabled={item.prompts[stage]===undefined}
      onClick={()=>{const prompts={...item.prompts};delete prompts[stage];change({prompts});}}>恢复本阶段默认</GhostButton></div>
    <label>初稿写作技能
      <Select aria-label="类别写稿技能" value={item.disableSkill?"!off":item.skill??""}
        onChange={e=>change({disableSkill:e.target.value==="!off",skill:e.target.value==="!off"?null:e.target.value||null})}>
        <option value="">沿用默认</option><option value="!off">不使用技能</option>
        {item.skill&&!active&&<option value={item.skill}>{item.skill} · 待核对</option>}
        {skills.map(s=><option key={s.id} value={s.slug}>{s.name} · {s.slug}</option>)}
      </Select>
    </label>
    {library.isError&&<p role="alert">技能库读取失败，请重新打开管理面板。</p>}
    {active&&<p>{active.description}</p>}
    <details><summary className="cursor-pointer">预览 · {stageNames[stage]}指引</summary>
      <p className="whitespace-pre-wrap">{semanticStageHint(item,stage)||"无附加提示"}</p>
    </details>
    <div className="flex flex-wrap gap-2 items-center">
      <PrimaryButton disabled={!dirty||!item.name.trim()||save.isPending} onClick={()=>save.mutate(item)}>保存类别</PrimaryButton>
      <GhostButton onClick={()=>pick(item.id||item.base)}>取消修改</GhostButton>
      <span role="status">{message || (dirty?"尚未保存":"")}</span>
    </div>
    {save.isError&&<p role="alert">{String(save.error)}</p>}
  </fieldset>;
}
