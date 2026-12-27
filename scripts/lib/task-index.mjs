import {actionCatalogPath} from "../director-args.mjs";

/** @type {Array<[string,string,string,string]>} */
const routes=[
  ["建项","项目","createProject","新建项目。已有项目先读 context --project 编号"],
  ["分镜","场景","upsertScene","新增或更新一场，整表用 storyboard"],
  ["配色","视觉","createColorScheme","建立方案，采用时再选中"],
  ["骨骼","设计系统","listDesignUnits","按 system_id 筛选 skeletal-motion"],
  ["试演","镜头","runShotTrials","仅运行已预检的 video 计划"],
  ["试改","稿件与画布","operateCreativeDraft","先读当前版本，再按目标局部修改"],
  ["审片","审查","listReviews","查看审查记录。表达复盘用 context --run 编号 --full"],
  ["批注","审查","createAnnotation","定位具体版本和画面后记录"],
  ["导出","交付","getDeliveryBoard","先核对冻结交付，再用 produce --run 编号 --output 文件 -- 渲染命令"],
  ["经验","知识库","searchLessons","按问题检索。构思时可加 --stage imagination --reference lessons"]
];

async function capabilitySummary(action){
  try{
    const {capabilities}=await action("listCapabilities");
    const missing=capabilities.filter(row=>!row.contracts?.length);
    return {registered:capabilities.length,
      wired:capabilities.filter(row=>row.status==="wired").length,
      manual:capabilities.filter(row=>row.status==="registered-manual").length,
      with_contracts:capabilities.length-missing.length,
      missing_contracts:missing.map(row=>row.slug)};
  }catch{
    return {unavailable:true,lookup:["actions","--name","listCapabilities"]};
  }
}

export async function taskIndex(get,action){
  const names=new Set();
  let offset=0;
  for(;;){
    const page=await (await get(actionCatalogPath({limit:100,offset}))).json();
    for(const action of page.actions)names.add(action.name);
    if(page.nextOffset==null)break;
    if(!Number.isSafeInteger(page.nextOffset)||page.nextOffset<=offset)throw Error("动作目录分页异常");
    offset=page.nextOffset;
  }
  return {
    capabilities:await capabilitySummary(action),
    usage:"运行 node scripts/director.mjs 后接 lookup 中的参数。登记只表示接口存在，素材、项目状态和运行条件另行核对。",
    tasks:routes.map(([goal,domain,action,note])=>({goal,domain,action,note,registered:names.has(action),
      lookup:names.has(action)?["actions","--name",action]:null})),
    distinctions:["复盘解释表达选择，审查核对必验项，校准比较参考差异。",
      "风格分类用于查找，收藏记录个人偏好，参考特征描述样片，量尺记录测量事实。"]
  };
}
