import { styleStages } from "../shared/stage-summary.mjs";
import { designResourceIds, designResourceToken } from "../shared/design-resources.mjs";
const usage = "命令：operate --project 编号 --target manuscript|storyboard|canvas|studio|review [--apply 项目内的编辑JSON文件路径] [--preview | --inspect] [--pass beauty|clay|wire] [--scene 编号 --sketch ID --frame 帧 --time 秒] [--run 编号 --batch ID --output-ref 引用] | search --query 检索词 [--scope all|lessons|resources|capabilities|skills|guides|projects|units] [--limit 1..8] [--project 编号] | search --scope capabilities --id 能力编号 | context --project 编号 [--scene 场景ID] [--stage 阶段] [--reference notes|lessons|card:编号] [--explore 本次要求] [--query 关键词] [--since 摘要] | storyboard --project 编号 --file 分镜表 | context --run 编号 [--full [--music 独立音轨] | --scene 场景ID | --annotation 批注ID] [--skill slug] [--stage script|visual|direction|production] | inbox [--run 编号] [--all] | inbox --projects | lessons [--query 关键词] [--status candidate|verified|failed] [--limit 1..50] [--offset 非负整数] | lessons --id 编号 | resources [--query 关键词 [--project 编号] | --id 资源ID [--level 0..4] | --audit] | board-asset --file 素材路径 | board-asset --id 素材ID --out 新文件 | index [--tasks] | actions [--groups | --name 动作名 | [--group 组名] [--limit 1..100] [--offset 非负整数] [--schema [子动作[.阶段]|full]]] | health | backup | read [路径] | call 动作名 [--json JSON | --args-file 文件]";
const actionName = /^[A-Za-z][A-Za-z0-9_]*$/;

function fail(message) { throw new Error(`${message}。${usage}`); }
function positiveId(value) {
  const id = Number(value);
  if (!/^\d+$/.test(value ?? "") || !Number.isSafeInteger(id) || id <= 0) fail("--run 后需要正整数执行单编号");
  return id;
}

function integerOption(value, option, min, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!/^\d+$/.test(value ?? "") || !Number.isSafeInteger(number) || number < min || number > max) fail(`${option} 需要 ${min}..${max} 范围内的整数`);
  return number;
}

export function parseActionInput(text) {
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("动作参数必须是 JSON 对象");
  return value;
}

export function parseDirectorArgs(argv) {
  const [command = "index", ...args] = argv;
  if(command==="index" && args.length===1 && args[0]==="--tasks")return {command,tasks:true};
  if (["index", "health", "backup"].includes(command)) {
    if (args.length) fail(`${command} 不接受额外参数`);
    return { command };
  }
  if (command === "board-asset") {
    const validPath=value=>value?.trim()&&!value.startsWith("--");
    if(args.length===2&&args[0]==="--file"&&validPath(args[1]))return {command,file:args[1]};
    if(args.length===4&&args[0]==="--id"&&/^[a-f0-9]{64}$/.test(args[1])&&args[2]==="--out"&&validPath(args[3]))
      return {command,id:args[1],out:args[3]};
    fail("board-asset 只接受 --file 本地文件，或 --id 素材ID --out 新文件");
  }
  if (command === "operate") {
    const values=new Map();
    const allowed=["--project","--target","--apply","--preview","--inspect","--scene","--sketch","--frame","--time","--run","--batch","--output-ref","--pass"];
    for (let i=0;i<args.length;i++) {
      const flag=args[i];
      if(!allowed.includes(flag)||values.has(flag))fail(`未知或重复创作参数：${flag}`);
      if(flag==="--preview"||flag==="--inspect"){values.set(flag,true);continue;}
      const value=args[++i];
      if(!value?.trim()||value.startsWith("--"))fail(`${flag} 缺少参数值`);
      values.set(flag,value);
    }
    const projectId=integerOption(values.get("--project"),"--project",1), target=values.get("--target");
    if(!["manuscript","storyboard","canvas","studio","review"].includes(target))fail("--target 需要指定一个受支持的创作对象");
    const preview=values.has("--preview"), inspect=values.has("--inspect"), apply=values.get("--apply");
    if(apply && ["{","["].includes(apply.trimStart()[0]))fail("--apply 需要项目内的 JSON 文件路径，请先将编辑内容保存为文件");
    const pass=values.get("--pass");
    if(pass!==undefined&&(!preview||target!=="studio"||!["beauty","clay","wire"].includes(pass)))fail("--pass 仅用于影棚预览：beauty、clay、wire");
    if(inspect&&target!=="canvas")fail("--inspect 仅用于画布数值检查");
    const frame=values.has("--frame")?integerOption(values.get("--frame"),"--frame",0,1000000):undefined;
    const time=values.has("--time")?Number(values.get("--time")):undefined;
    if (time!==undefined&&(!/^\d+(?:\.\d+)?$/.test(values.get("--time"))||!Number.isFinite(time)||time<0||time>(target==="canvas"?14400:120)))
      fail("--time 秒数超出目标范围");
    if(frame!==undefined&&time!==undefined)fail("只能指定 --frame 或 --time 之一");
    if ((frame!==undefined&&(!(preview||inspect)||!["review","canvas"].includes(target)))||
        (time!==undefined&&(!(preview||inspect)||!["canvas","studio"].includes(target))))fail("指定时刻须预览或检查匹配目标；审片用帧，影棚用秒，画布可用帧或秒");
    const sceneId=values.has("--scene")?integerOption(values.get("--scene"),"--scene",1):undefined;
    const sketchId=values.get("--sketch");
    if(sceneId!==undefined&&target!=="storyboard")fail("--scene 仅用于分镜");
    if(sketchId&&(target!=="canvas"||!/^[-_a-z0-9]{1,80}$/i.test(sketchId)))fail("--sketch 需要有效的画布 ID");
    let review;
    if(target==="review"){
      if(apply||!preview||frame===undefined)fail("审片用 --preview --frame 明确指定原片帧；批注写入继续用正式批注动作");
      const run_id=integerOption(values.get("--run"),"--run",1), batch_id=values.get("--batch"), output_ref=values.get("--output-ref");
      if(!batch_id||!/^[-_a-z0-9]{1,160}$/i.test(batch_id)||!output_ref||output_ref.length>500||
         /[\\:\u0000-\u001f\u007f]/.test(output_ref)||output_ref.split("/").some(part=>!part.trim()||part==="."||part===".."))
        fail("审片需要对应批次及已经登记的项目相对产物引用");
      review={run_id,batch_id,output_ref};
    } else if (["--run","--batch","--output-ref"].some(flag=>values.has(flag))) fail("执行单和批次参数仅用于审片预览");
    return {command,projectId,target,preview,apply,sceneId,sketchId,frame,time,review,...(pass?{pass}:{}),...(inspect?{inspect:true}:{})};
  }
  if (command === "actions") {
    if (args.length === 1 && args[0] === "--groups") return { command, groups: true };
    const options = { command };
    const seen = new Set();
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (!["--name", "--group", "--schema", "--limit", "--offset"].includes(flag) || seen.has(flag))
        fail(`未知或重复动作目录参数：${flag}`);
      seen.add(flag);
      if (flag === "--schema") {
        options.schema = true;
        if(args[i+1]&&!args[i+1].startsWith("--")){const part=args[++i];if(!/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)?$/.test(part))fail("无效的动作子 schema 名称");options.schemaPart=part;}
        continue;
      }
      const value = args[++i];
      if (!value || value.startsWith("--")) fail(`${flag} 缺少参数值`);
      if (flag === "--limit") options.limit = integerOption(value, flag, 1, 100);
      else if (flag === "--offset") options.offset = integerOption(value, flag, 0);
      else {
        if (!actionName.test(value)) fail(`${flag} 需要有效的动作名或组名`);
        if (flag === "--name") options.name = value;
        else options.group = value;
      }
    }
    if(options.schemaPart&&!options.name)fail("子 schema 需要指定 --name 动作名");
    if (options.name && ["--group", "--limit", "--offset"].some(flag => seen.has(flag)))
      fail("actions --name 不能与分组或分页混用");
    return options;
  }
  if (command === "resources") {
    if (!args.length) return { command, query: "" };
    if(args.length===1 && args[0]==="--audit") return {command,audit:true};
    let projectId;
    const projectIndex=args.indexOf("--project");
    if(projectIndex>=0){
      if(args[0]!=="--query"||args.length!==4||projectIndex!==2)fail("resources --project 只能与 --query 合用");
      projectId=integerOption(args[projectIndex+1],"--project",1);args.splice(projectIndex,2);
    }
    const projection = args.length===4 && args[0]==="--id" && args[2]==="--level"
      ? {level:integerOption(args.splice(2)[1],"--level",0,4)} : {};
    const [option, value, ...extra] = args;
    const refs = designResourceIds(value ?? "");
    if (!extra.length && refs.length && refs.length <= 100) {
      if (option === "--id" && refs.length === 1) return { command, ...projection, id: refs[0] };
      if (option === "--query") return { command, query: refs.map(designResourceToken).join(" "),...(projectId!==undefined&&{projectId}) };
    }
    if (extra.length || !value?.trim() || value.startsWith("--") || value.length > 150) fail("resources 需要一个资源 ID 或搜索词");
    if (option === "--id" && /^[a-z0-9][a-z0-9_.-]*$/.test(value)) return { command, ...projection, id: value };
    if (option === "--query") return { command, query: value.trim(),...(projectId!==undefined&&{projectId}) };
    fail("resources 只接受 --query 关键词或 --id 资源ID");
  }
  if (command === "search") {
    const values = new Map();
    for (let i = 0; i < args.length; i += 2) {
      const [flag, value] = [args[i], args[i + 1]];
      if (!["--query", "--scope", "--limit", "--id", "--project"].includes(flag) || values.has(flag)) fail(`未知或重复参数：${flag}`);
      if (!value?.trim() || value.startsWith("--")) fail(`${flag} 缺少参数值`);
      values.set(flag, value);
    }
    const scope = values.get("--scope") ?? "all";
    if (!["all", "lessons", "resources", "capabilities", "skills", "guides", "projects", "units"].includes(scope)) fail("--scope 需要 all、lessons、resources、capabilities、skills、guides、projects 或 units");
    if (values.has("--id")) {
      if (scope !== "capabilities" || values.size !== 2) fail("search --id 只用于按能力编号读详情");
      return { command, scope, id: integerOption(values.get("--id"), "--id", 1) };
    }
    let query = values.get("--query")?.trim();
    const refs = designResourceIds(query ?? "");
    if (refs.length && refs.length <= 100 && ["all","resources"].includes(scope)) query = refs.map(designResourceToken).join(" ");
    else if (!query || query.length > 500) fail("search 需要 1..500 字符的 --query 查询");
    const limit = values.has("--limit") ? integerOption(values.get("--limit"), "--limit", 1, 8) : 4;
    return { command, query, scope, limit, ...(values.has("--project")&&{projectId:integerOption(values.get("--project"),"--project",1)}) };
  }
  if (command === "lessons") {
    const seen = new Set();
    let lessonId;
    let query = "";
    let status;
    let limit = 8;
    let offset = 0;
    for (let i = 0; i < args.length; i++) {
      const option = args[i];
      if (!["--id", "--query", "--status", "--limit", "--offset"].includes(option) || seen.has(option)) fail(`未知或重复参数：${option}`);
      seen.add(option);
      const value = args[++i];
      if (value === undefined || value.startsWith("--")) fail(`${option} 缺少参数值`);
      if (option === "--id") lessonId = integerOption(value, option, 1);
      else if (option === "--query") {
        query = value.trim();
        if (query.length > 500) fail("--query 去除两端空白后不能超过 500 个字符");
      } else if (option === "--status") {
        if (!["candidate", "verified", "failed"].includes(value)) fail("--status 只能是 candidate、verified 或 failed");
        status = value;
      } else if (option === "--limit") limit = integerOption(value, option, 1, 50);
      else offset = integerOption(value, option, 0);
    }
    if (lessonId !== undefined) {
      if (seen.size !== 1) fail("lessons --id 不能与搜索选项混用");
      return { command, lessonId };
    }
    return { command, lessonSearch: { query, ...(status ? { status } : {}), limit, offset } };
  }
  if (command === "inbox" && args.includes("--projects")) {
    const flags = args.filter(arg => arg !== "--projects");
    if (args.length > 2 || new Set(args).size !== args.length || flags.some(arg => arg !== "--all")) {
      fail("请用 inbox --projects 查看工作台信箱");
    }
    return { command, projects: true };
  }
  if (command === "storyboard" || (command === "context" && args.includes("--project"))) {
    const values=new Map();
    const flags=command==="storyboard" ? ["--project","--file"] : ["--project","--scene","--stage","--query","--since","--reference","--explore"];
    for(let i=0;i<args.length;i+=2) {
      const key=args[i], value=args[i+1]?.trim();
      if(!flags.includes(key) || values.has(key) || !value || value.startsWith("--")) fail("无效或重复的项目参数 "+key);
      values.set(key,value);
    }
    const projectId=integerOption(values.get("--project"),"--project",1);
    if(command==="storyboard") {
      if(!values.has("--file")) fail("请指定分镜文件 --file");
      return {command,projectId,file:values.get("--file")};
    }
    const stage=values.get("--stage"), since=values.get("--since"), query=values.get("--query");
    if(stage && ![...styleStages,"imagination","reverse","revision","delivery","review"].includes(stage)) fail("未知创作阶段");
    if(since && !/^[a-f0-9]{20}$/.test(since)) fail("请传入上次返回的 revision");
    if(query?.length>500) fail("检索词最多 500 字符");
    const reference=values.get("--reference");
    if(reference && (stage!=="imagination"||!/^(notes|lessons|card:[a-z][a-z0-9-]{0,47})$/.test(reference)))
      fail("仅在 --stage imagination 时可选择 --reference notes、lessons 或 card:卡片编号");
    const exploration=values.get("--explore");
    if(exploration && (stage!=="imagination" || reference || query || exploration.length>1000))
      fail("--explore 仅用于 --stage imagination；本次要求最多 1000 字符，不与 --reference 或 --query 混用");
    return {command,projectId,stage,sceneId:values.get("--scene"),query,since,...(reference&&{reference}),...(exploration&&{exploration})};
  }
  if (command === "context" || command === "inbox") {
    let runId;
    let all = false;
    let music;
    let full = false;
    let sceneId;
    let annotationId;
    let skillSlug;
    let styleStage;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--run" && runId === undefined) runId = positiveId(args[++i]);
      else if (command === "inbox" && args[i] === "--all" && !all) all = true;
      else if (command === "context" && args[i] === "--music" && !music) {
        music=args[++i];
        if(!music||music.startsWith("--"))fail("--music 需要本地独立配乐文件");
      }
      else if (command === "context" && args[i] === "--full" && !full && !sceneId && !annotationId) full = true;
      else if (command === "context" && args[i] === "--scene" && !full && !sceneId && !annotationId) {
        sceneId = args[++i]?.trim();
        if (!sceneId || sceneId.startsWith("--") || sceneId.length > 160) fail("--scene 需要场景 ID");
      }
      else if (command === "context" && args[i] === "--annotation" && !full && !sceneId && !annotationId) annotationId = integerOption(args[++i], "--annotation", 1);
      else if (command === "context" && args[i] === "--stage" && !styleStage) {
        styleStage = args[++i];
        if (!styleStages.includes(styleStage)) fail("--stage 需要 script、visual、direction 或 production");
      }
      else if (command === "context" && args[i] === "--skill" && !skillSlug) {
        skillSlug = args[++i];
        if (!/^[a-z0-9][a-z0-9_-]{0,119}$/.test(skillSlug ?? "")) fail("--skill 需要登记的 Skill slug");
      }
      else fail(`未知或重复参数：${args[i]}`);
    }
    if (styleStage && !sceneId && !annotationId) fail("--stage 只能用于场景或批注交接");
    if (skillSlug && !sceneId && !annotationId) fail("--skill 只能用于场景或批注交接");
    if (command === "context" && runId === undefined) fail("context 必须指定 --run 编号");
    if(music&&!full)fail("--music 需要 --full");
    return { command, runId, all, ...(music?{music}:{}), ...(full ? { full } : {}), ...(sceneId ? { sceneId } : {}), ...(annotationId ? { annotationId } : {}), ...(styleStage ? { styleStage } : {}), ...(skillSlug ? { skillSlug } : {}) };
  }
  if (command === "read") {
    if (args.length > 1 || (args.length && (!/^\/(?!\/)/.test(args[0]) || args[0].includes("\\")))) fail("read 需要一个以 / 开头的本地 HTTP 路径");
    return { command, path: args[0] ?? "/architecture/INDEX.md" };
  }
  if (command === "call") {
    const [action, mode, input, ...extra] = args;
    if (!actionName.test(action ?? "")) fail("call 需要动作名");
    if (mode === undefined) return { command, action, input: {} };
    if (extra.length || !["--json", "--args-file"].includes(mode) || input === undefined || !input.trim()) fail("call 只接受一组 --json JSON 或 --args-file 文件，不支持 --dry-run 等额外选项");
    return mode === "--json" ? { command, action, input: parseActionInput(input) } : { command, action, argsFile: input };
  }
  fail(`未知命令：${command}`);
}

/** @param {{ command: string, name?: string, schema?: boolean, schemaPart?:string, groups?: boolean, group?: string, limit?: number, offset?: number }} options */
export function actionCatalogPath({ name, schema, schemaPart, groups, group, limit, offset }) {
  const params = new URLSearchParams();
  if (name || schema) params.set("schema", "1");
  if (groups) params.set("groups", "1");
  if(schemaPart)params.set("part",schemaPart);
  for (const [key, value] of Object.entries({ name, group, limit, offset })) {
    if (value !== undefined) params.set(key, String(value));
  }
  return params.size ? `/api/actions?${params}` : "/api/actions";
}
