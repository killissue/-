/** Read-only handoff. Never promote available assets to approved references. */
export function uniqueScope(index){
 const single=key=>{
  const group=index.groups.find(g=>g.key===key);
  const id=Number(group?.entities?.[0]?.ref);
  return group?.count===1&&Number.isSafeInteger(id)&&id>0?id:undefined;
 };
 const project=single("projects");
 return project?{project,run:single("runs")}:null;
}
export function handoff({brief:b,assets,settings},run){
 if(run&&(run.project_id!==b.project||run.run_id!==b.run))throw Error("执行单与项目不匹配");
 const used=new Set(b.refs.map(a=>a.key));
 const candidates=assets.filter(a=>!used.has(a.key)&&settings?.links?.[a.key]!=="排除"&&a.type==="草图");
 const latest=run?.latest_batch;
 return {
  project:b.project,name:b.name,goal:b.goal,script_version:b.scriptVersion,
  run:b.run,stage:run?.workflow?.label??b.stage,
  latest:latest?{batch:latest.id,asset:latest.asset,manual:latest.manual,failed:latest.failed}:undefined,
  decisions:run?.decisions?.slice(-3),pending:b.pending.slice(0,3),warnings:b.warnings,
  constraints:[b.memory,b.preference,b.intent,b.runNotes,b.runPreference].filter(Boolean),
  linked:b.refs.map(({key,title,role})=>({key,title,role})),
  available_only:candidates.slice(0,5).map(({key,title,revision})=>({key,title,revision})),
  note:"未关联草图仅供查找，按本次明确需求取用。交付不代表验收。未记录的对话不在摘要内。",
  next:b.run?"context --run "+b.run:"context --project "+b.project
 };
}
