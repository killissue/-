import { styleStages } from "../shared/stage-summary.mjs";
import { designResourceIds, designResourceToken } from "../shared/design-resources.mjs";
const usage = "命令：search --query 检索词 [--scope all|lessons|resources|capabilities|skills|guides|projects|units] [--limit 1..8] | search --scope capabilities --id 能力编号 | context --project 编号 [--scene 场景ID] [--stage 阶段] [--query 关键词] [--since 摘要] | storyboard --project 编号 --file 分镜表 | context --run 编号 [--full | --scene 场景ID | --annotation 批注ID] [--skill slug] [--stage script|visual|direction|production] | inbox [--run 编号] [--all] | inbox --projects | lessons [--query 关键词] [--status candidate|verified|failed] [--limit 1..50] [--offset 非负整数] | lessons --id 编号 | resources [--query 关键词 | --id 资源ID | --audit] | index | actions [--name 动作名] | health | backup | read [路径] | call 动作名 [--json JSON | --args-file 文件]";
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
  if (["index", "health", "backup"].includes(command)) {
    if (args.length) fail(`${command} 不接受额外参数`);
    return { command };
  }
  if (command === "actions") {
    if (!args.length) return { command };
    if (args.length !== 2 || args[0] !== "--name" || !actionName.test(args[1] ?? "")) fail("actions 只支持 --name 动作名");
    return { command, name: args[1] };
  }
  if (command === "resources") {
    if (!args.length) return { command, query: "" };
    if(args.length===1 && args[0]==="--audit") return {command,audit:true};
    const [option, value, ...extra] = args;
    const refs = designResourceIds(value ?? "");
    if (!extra.length && refs.length && refs.length <= 100) {
      if (option === "--id" && refs.length === 1) return { command, id: refs[0] };
      if (option === "--query") return { command, query: refs.map(designResourceToken).join(" ") };
    }
    if (extra.length || !value?.trim() || value.startsWith("--") || value.length > 150) fail("resources 需要一个资源 ID 或搜索词");
    if (option === "--id" && /^[a-z0-9][a-z0-9_.-]*$/.test(value)) return { command, id: value };
    if (option === "--query") return { command, query: value.trim() };
    fail("resources 只接受 --query 关键词或 --id 资源ID");
  }
  if (command === "search") {
    const values = new Map();
    for (let i = 0; i < args.length; i += 2) {
      const [flag, value] = [args[i], args[i + 1]];
      if (!["--query", "--scope", "--limit", "--id"].includes(flag) || values.has(flag)) fail(`未知或重复参数：${flag}`);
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
    return { command, query, scope, limit };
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
    const flags=command==="storyboard" ? ["--project","--file"] : ["--project","--scene","--stage","--query","--since"];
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
    if(stage && ![...styleStages,"reverse","revision","delivery","review"].includes(stage)) fail("未知创作阶段");
    if(since && !/^[a-f0-9]{20}$/.test(since)) fail("请传入上次返回的 revision");
    if(query?.length>500) fail("检索词最多 500 字符");
    return {command,projectId,stage,sceneId:values.get("--scene"),query,since};
  }
  if (command === "context" || command === "inbox") {
    let runId;
    let all = false;
    let full = false;
    let sceneId;
    let annotationId;
    let skillSlug;
    let styleStage;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "--run" && runId === undefined) runId = positiveId(args[++i]);
      else if (command === "inbox" && args[i] === "--all" && !all) all = true;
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
    return { command, runId, all, ...(full ? { full } : {}), ...(sceneId ? { sceneId } : {}), ...(annotationId ? { annotationId } : {}), ...(styleStage ? { styleStage } : {}), ...(skillSlug ? { skillSlug } : {}) };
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
