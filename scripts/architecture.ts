import { actionGroups, actionLayers, layerLabels } from "../server/src/actions/index";

// Read registry metadata only. No workspace database or running service required.
const query=process.argv[2];
const groups=Object.entries(actionGroups).map(([group,actions])=>({
  group,layer:actionLayers[group]!,names:Object.keys(actions)
}));
const result=Object.entries(layerLabels).flatMap(([layer,label])=>{
  const owned=groups.filter(g=>g.layer===layer&&(!query||query===layer||query===g.group||g.names.includes(query)));
  return owned.length?[{layer,label,count:owned.reduce((n,g)=>n+g.names.length,0),
    groups:owned.map(({group,names})=>({group,count:names.length,...(query&&{actions:names})}))}]:[];
});
if(!result.length){
  console.error("未找到对应维护层、动作组或动作。请使用完整标识。");
  process.exitCode=1;
}else console.log(JSON.stringify(result,null,2));
