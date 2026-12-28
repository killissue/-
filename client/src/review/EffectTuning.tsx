import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pane } from "tweakpane";
import { api } from "../api";
import { effectRecipeSchema, effectValuesSchema, type EffectRecipe, type EffectValues } from "../../../shared/effect-tuning";
import { AmberEffectsScene } from "./AmberEffectsScene";
import "./effect-tuning.css";
import { apiFetch } from "../control-auth";

class SceneBoundary extends Component<{children:ReactNode},{failed:boolean}> {
  override state={failed:false};
  static getDerivedStateFromError() {return {failed:true};}
  override render() {return this.state.failed?<p role="status">实时预览无法启动。可返回审片播放已交付的视频。</p>:this.props.children;}
}
function equal(a:EffectValues,b:EffectValues) {
  return a.rebound===b.rebound&&a.particles===b.particles&&a.bloom===b.bloom;
}

function ParameterPane({values,change}:{values:EffectValues;change:(values:EffectValues)=>void}) {
  const container=useRef<HTMLDivElement>(null);
  const pane=useRef<Pane|null>(null);
  const buffer=useRef({...values});
  const commit=useRef(change);
  commit.current=change;
  useEffect(()=>{
    if(!container.current) return;
    const current=new Pane({container:container.current});
    pane.current=current;
    const options=[
      {key:"rebound",label:"回弹幅度",min:.45,max:1.6,step:.01},
      {key:"particles",label:"火花数量",min:0,max:360,step:1},
      {key:"bloom",label:"泛光强度",min:0,max:1.7,step:.01},
    ] as const;
    for(const {key,label,min,max,step} of options){
      const binding=current.addBinding(buffer.current,key,{label,min,max,step});
      binding.element.querySelector("input")?.setAttribute("aria-label",label);
      binding.on("change",()=>{
        const parsed=effectValuesSchema.safeParse({
          rebound:Math.round(buffer.current.rebound*100)/100,
          particles:Math.round(buffer.current.particles),
          bloom:Math.round(buffer.current.bloom*100)/100,
        });
        if(parsed.success) commit.current(parsed.data);
      });
    }
    return ()=>{current.dispose();pane.current=null;};
  },[]);
  useEffect(()=>{Object.assign(buffer.current,values);pane.current?.refresh();},[values]);
  return <div ref={container} className="fx-pane" aria-label="Tweakpane 参数"/>
}

type OpenedRecipe = {recipe:EffectRecipe;refPath:string;projectId:number;runId:number;batchId:string;initialFrame:number;
  revision:number;initialValues:EffectValues;writable:boolean};
function Preview({recipe,refPath,projectId,runId,batchId,initialFrame,revision,initialValues,writable}:OpenedRecipe) {
  const [values,setValues]=useState(initialValues);
  const [saved,setSaved]=useState(initialValues);
  const [frame,setFrame]=useState(Math.min(recipe.frames-1,Math.max(0,initialFrame)));
  const [comparing,setComparing]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [success,setSuccess]=useState("");
  const client=useQueryClient();
  const save=useMutation({mutationFn:(settings:EffectValues)=>api.applyDesignSpace({project_id:projectId,expected_revision:revision,
    operation:{kind:"effect_tuning",segment_id:recipe.segment_id,tuning:{run_id:runId,batch_id:batchId,ref:refPath,values:settings}}}),
  onSuccess:(view,submitted)=>{
    client.setQueryData(["design-space",projectId],view);
    setSaved(submitted);
    setSuccess(`参数已保存到设计段落 · 修订 ${view.revision}`);
  },onError:()=>{
    void client.invalidateQueries({queryKey:["design-space",projectId]});
  }});
  useEffect(()=>{
    if(!playing) return;
    const handle=window.setInterval(()=>setFrame(value=>(value+1)%recipe.frames),1000/recipe.fps);
    return ()=>window.clearInterval(handle);
  },[playing,recipe.fps,recipe.frames]);
  const show=comparing?recipe.values:values;
  const edit=(settings:EffectValues)=>{
    setValues(settings);setComparing(false);setSuccess("");
  };
  const dirty=!equal(values,saved);
  return <div className="fx-tuning">
    <div className="fx-motion">
      <div className="fx-canvas-host">
        <SceneBoundary><AmberEffectsScene recipe={recipe} frame={frame} values={show}/></SceneBoundary>
      </div>
      <div className="fx-transport">
        <button type="button" className="app-button" onClick={()=>setPlaying(!playing)}>{playing?"暂停特效":"播放特效"}</button>
        <label>镜头帧<input type="range" aria-label="镜头帧" min={0} max={recipe.frames-1} step={1} value={frame}
          onChange={event=>{setPlaying(false);setFrame(event.currentTarget.valueAsNumber);}}/></label>
        <output>{frame} / {recipe.frames-1}</output>
      </div>
      <span className="fx-hint">{comparing?"样片参数":"当前试调"} · {recipe.fps} fps</span>
    </div>
    <section className="fx-controls" aria-label="特效参数">
      <h3>{recipe.title}</h3>
      <ParameterPane values={values} change={edit}/>
      <div className="fx-buttons">
        <button type="button" className="app-button" aria-pressed={comparing} onClick={()=>setComparing(!comparing)}>{comparing?"返回试调":"对照样片参数"}</button>
        <button type="button" className="app-button" disabled={!dirty||save.isPending} onClick={()=>edit(saved)}>恢复已存参数</button>
        <button type="button" className="app-button is-primary" disabled={!writable||!dirty||save.isPending}
          onClick={()=>save.mutate(values)}>保存参数到设计段落</button>
      </div>
      <p className="fx-hint">保存用于下一次制作。审片视频对应各自交付时的参数。</p>
      {success?<p role="status">{success}</p>:null}
      {save.isError?<p role="alert">{save.error.message}</p>:null}
    </section>
  </div>;
}

export default function EffectTuning(props:Omit<OpenedRecipe,"recipe"|"revision"|"initialValues"|"writable">) {
  const recipe=useQuery({queryKey:["effect-recipe",props.refPath],queryFn:async({signal})=>{
    const response=await apiFetch("/"+props.refPath,{signal});
    if(!response.ok) throw new Error("本机特效配方无法读取");
    return effectRecipeSchema.parse(await response.json());
  }});
  const design=useQuery({queryKey:["design-space",props.projectId],queryFn:()=>api.getDesignSpace({project_id:props.projectId})});
  if(recipe.isError||design.isError) return <p role="alert">{recipe.error?.message??design.error?.message}</p>;
  if(!recipe.data||!design.data) return <p role="status">正在加载本机特效预览…</p>;
  const segment=design.data.state.segments.find(item=>item.id===recipe.data.segment_id);
  const match=segment?.effect_tuning?.ref===props.refPath?segment.effect_tuning:undefined;
  return <Preview {...props} recipe={recipe.data} revision={design.data.revision} initialValues={match?.values??recipe.data.values}
    writable={!!segment}/>;
}
