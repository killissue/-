import type {ActionsModule} from "../../../runtime/actions";

// Published positions are independent of source-file and group order.
// Unpublished actions follow registration order until the next release.
export function assembleActions<L extends string>(
  registry:Record<string,{layer:L;actions:ActionsModule}>,
  published:readonly string[],
){
  const actionGroups:Record<string,ActionsModule>=Object.create(null);
  const actionLayers:Record<string,L>=Object.create(null);
  const owners=new Map<string,string>();
  for(const [group,{layer,actions}] of Object.entries(registry)){
    if(!group.trim()||!Object.keys(actions).length)throw Error("动作组为空："+group);
    actionGroups[group]=actions;
    actionLayers[group]=layer;
    for(const name of Object.keys(actions)){
      if(!name.trim()||Object.hasOwn(Object.prototype,name)||/^\d+$/.test(name))
        throw Error("无效动作名："+name);
      if(owners.has(name))throw Error("动作重名："+name+"（"+owners.get(name)+" 与 "+group+"）");
      owners.set(name,group);
    }
  }
  if(new Set(published).size!==published.length)throw Error("已发布顺序含重复动作");
  const implementations:ActionsModule=Object.create(null);
  for(const name of new Set([...published,...owners.keys()])){
    const group=owners.get(name);
    if(group!==undefined)implementations[name]=actionGroups[group]![name]!;
  }
  return {actionGroups,actionLayers,implementations};
}
