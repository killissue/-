import assert from "node:assert/strict";
import {writeFileSync,readFileSync} from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { testDir } from "../scripts/lib/test-work.mjs";
import { directorCall } from "../scripts/lib/director-api.mjs";

const fixture=testDir("creative-path"),port=process.env.DIRECTOR_PATH_TEST_PORT??"18987",base="http://127.0.0.1:"+port;
const bun=process.env.DIRECTOR_TEST_BUN??(process.platform==="win32"?resolve("node_modules/bun/bin/bun.exe"):"bun");
const service=spawn(bun,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(fixture,"data")},stdio:["ignore","pipe","pipe"]});
const stopped=new Promise(done=>service.once("close",done));let logs="",browser;
for(const fd of [service.stdout,service.stderr])fd.on("data",chunk=>logs=(logs+chunk).slice(-6000));
const call=(name,args={})=>directorCall(name,args,base);
try{
  for(let attempt=0;;attempt++){
    const health=await fetch(base+"/api/health",{signal:AbortSignal.timeout(800)}).then(res=>res.json()).catch(()=>null);
    if(health?.pid===service.pid)break;
    if(attempt>=80||service.exitCode!==null)throw Error("隔离服务未启动："+logs);
    await delay(150);
  }
  const executablePath=process.env.DIRECTOR_TEST_BROWSER;
  browser=await chromium.launch(executablePath?{executablePath,args:["--no-sandbox"]}:{channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:960},reducedMotion:"reduce"});
  page.setDefaultTimeout(15000);
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const projectCount=async()=>(await call("listProjects")).projects.length;
  const originalCount=await projectCount();
  await page.goto(base+"/?module=projects");
  const group=page.getByRole("group",{name:"新建项目入口",exact:true}), regular=group.getByRole("button",{name:"＋ 新建项目",exact:true});
  const brain=group.getByRole("button",{name:"打开创作路径",exact:true});
  assert.equal(await brain.evaluate(el=>getComputedStyle(el,"::after").transitionDuration),"0s");
  await page.emulateMedia({reducedMotion:"no-preference"});
  const atRest=await brain.boundingBox();
  assert.equal(await brain.evaluate(el=>getComputedStyle(el).opacity),"0");
  assert.equal(await brain.evaluate(el=>getComputedStyle(el).pointerEvents),"none");
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-新建项目未悬停.png"),clip:{x:0,y:0,width:1440,height:232},animations:"disabled"});
  await regular.hover();
  // Capture the actual computed intermediate state, not just the CSS declaration.
  const trace=await brain.evaluate(el=>new Promise(resolve=>{
    const samples=[];const start=performance.now();
    const tick=()=>{
      const {opacity,transform}=getComputedStyle(el,"::after");
      samples.push({opacity:Number(opacity),transform});
      if(performance.now()-start<310)requestAnimationFrame(tick);else resolve(samples);
    };
    tick();
  }));
  assert.ok(trace.some(frame=>frame.opacity>0&&frame.opacity<.6));
  assert.ok(trace.at(-1).opacity>=.6);
  assert.deepEqual(await brain.boundingBox(),atRest);
  await page.mouse.move(0,0);
  await page.waitForFunction(()=>Number(getComputedStyle(document.querySelector(".project-entry-brain"),"::after").opacity)===0);
  await page.emulateMedia({reducedMotion:"reduce"});
  await regular.hover();
  await brain.hover();
  const full=await group.boundingBox(), edge=await brain.boundingBox();
  assert.ok(Math.abs(edge.width/full.width-1/3)<.02);
  assert.equal(await brain.evaluate(el=>getComputedStyle(el,"::before").opacity),"0.22");
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-新建项目双入口.png"),clip:{x:0,y:0,width:1440,height:232},animations:"disabled"});
  await regular.click();
  const name=page.getByLabel("新项目名称",{exact:true});
  await name.fill("表单已有名称");
  await brain.focus();
  await page.keyboard.press("Enter");
  const dialog=page.getByRole("dialog",{name:"创作推理板",exact:true});
  await dialog.waitFor();
  assert.equal(await dialog.locator("[data-path-card]").count(),6);
  await dialog.locator("[data-thread]").first().waitFor({state:"attached"});
  const put=async(card,text)=>{
    await dialog.locator(`[data-path-card="${card}"]`).click();
    await dialog.getByLabel("线索内容",{exact:true}).fill(text);
  };
  await dialog.getByLabel("项目名（选填）").fill("最后一盏灯");
  await put("question","不靠旁白，观众能看出行人为什么停下吗？");
  await put("evidence","旧街夜景、路灯照片、三种不同距离的脚步采样。");
  await put("proof","把声音关掉再看一遍：抬手前是否已经看出她注意到了灯？");
  await put("script","开场：一路快走。\n转折：经过最后一盏灯时慢下来。\n收尾：抬手，停半拍再切黑。");
  await put("image","街巷全景 → 路灯旁中景。亮区只够照到手和半边脸。");
  await put("sound","三声快脚步，停住。抬手那一下不给音乐提示。");
  await dialog.getByRole("button",{name:"＋ 新线索",exact:true}).click();
  await dialog.getByLabel("线索标题",{exact:true}).fill("反例");
  await dialog.getByRole("button",{name:"钉上去",exact:true}).click();
  await dialog.getByLabel("线索内容",{exact:true}).fill("别把整条街打暖，路灯才是人物真正注意到的东西。");
  await dialog.getByRole("button",{name:"开始连线",exact:true}).click();
  await dialog.locator('[data-path-card="image"]').click();
  assert.equal(await dialog.locator("[data-thread]").count(),7);
  assert.equal(await projectCount(),originalCount);
  await page.reload();
  await regular.hover();await brain.click();
  await dialog.getByText("反例",{exact:true}).waitFor();
  assert.equal(await dialog.getByLabel("线索内容",{exact:true}).inputValue(),"不靠旁白，观众能看出行人为什么停下吗？");
  await dialog.locator("[data-thread]").first().waitFor({state:"attached"});
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-创作推理板.png"),animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  const editButton=dialog.getByRole("button",{name:"编辑选中纸片",exact:true});
  await editButton.click();
  assert.ok(await dialog.getByLabel("线索内容",{exact:true}).evaluate(el=>el===document.activeElement));
  await dialog.getByRole("button",{name:"开始连线",exact:true}).click();
  await page.keyboard.press("Escape");
  assert.ok(await dialog.isVisible());
  assert.equal(await dialog.getByRole("button",{name:"开始连线",exact:true}).getAttribute("aria-pressed"),"false");
  await dialog.getByRole("button",{name:"← 返回创作项目",exact:true}).click();
  await dialog.waitFor({state:"hidden"});

  await page.setViewportSize({width:1440,height:960});
  await regular.click();await name.fill("已有名称优先");
  await group.getByRole("button",{name:"收起",exact:true}).hover();await brain.click();
  await dialog.getByRole("button",{name:"带入新建表单 →",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  assert.equal(await name.inputValue(),"已有名称优先");
  assert.match(await page.getByLabel("新项目创作目标",{exact:true}).inputValue(),/不靠旁白.*素材线索.*反例/);
  assert.equal(await page.getByLabel("新项目原文案",{exact:true}).inputValue(),"开场：一路快走。\n转折：经过最后一盏灯时慢下来。\n收尾：抬手，停半拍再切黑。");
  assert.equal(await projectCount(),originalCount);
  await page.getByRole("button",{name:"创建项目",exact:true}).click();
  await page.getByRole("heading",{name:"已有名称优先",exact:true}).waitFor();
  assert.equal(await projectCount(),originalCount+1);
  const made=(await call("listProjects")).projects.find(project=>project.name==="已有名称优先");
  const saved=await call("getProject",{id:made.id});
  assert.match(saved.project.goal,/不靠旁白/);
  assert.match(saved.versions[0].script,/停半拍再切黑/);
  await page.getByRole("button",{name:"← 全部项目",exact:true}).click();
  await regular.hover();await brain.click();
  await dialog.getByRole("button",{name:"建空壳并关联指引 →",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  await page.getByRole("heading",{name:"最后一盏灯",exact:true}).waitFor();
  await page.locator(".project-kind-heading[data-project-kind='path'] .project-kind-mark").getByText("推理板项目 · 待启动").waitFor();
  await page.getByRole("button",{name:"创作指引",exact:true}).click();
  const projectBrief=page.getByRole("dialog",{name:"创作指引",exact:true});
  await projectBrief.getByText("等待你让 AI 开始",{exact:false}).waitFor();
  await projectBrief.getByText("不靠旁白，观众能看出行人为什么停下吗？",{exact:true}).waitFor();
  const shell=(await call("listProjects")).projects.find(project=>project.name==="最后一盏灯");
  assert.equal(shell.creative_path_status,"waiting");
  assert.equal(await projectCount(),originalCount+2);
  const cli=(...args)=>JSON.parse(execFileSync(process.execPath,["scripts/director.mjs",...args],{
    env:{...process.env,DIRECTOR_URL:base},encoding:"utf8",timeout:15000,
  }));
  const summary=cli("context","--project",String(shell.id));
  assert.equal(summary.stage,"awaiting_start");
  assert.equal(summary.creative_path.board.links.length,7);
  assert.equal(cli("operate","--project",String(shell.id),"--target","manuscript").state.script,"");
  const first=cli("call","startCreativePathProject","--json",JSON.stringify({
    project_id:shell.id,brief_revision:summary.creative_path.brief_revision,expected_version_id:summary.creative_path.version_id,
    goal:"让观众看出行人为何驻足",script:"快步入画。看见唯一亮着的灯。停步，抬手，切黑。",
  }));
  assert.equal(first.project_id,shell.id);
  assert.equal(first.applied,true);
  const plan=cli("call","syncProjectStoryboard","--json",JSON.stringify({project_id:shell.id,fps:30,version_no:2,
    markdown:"| 镜头与时间 | 口播与重音 | 画面动作 |\n| --- | --- | --- |\n| 01 0–2 | 无旁白 | 快步入画 |\n| 02 2–5 | 脚步停止 | 路灯旁停步，抬手 |"}));
  assert.equal(plan.created,true);
  assert.equal((await call("listScenes",{project_id:shell.id})).scenes.length,2);
  assert.equal(await projectCount(),originalCount+2,"AI must not create a duplicate");
  await call("createProject",{name:"拆解·玻璃反光",goal:"复看构图",script:"",project_mode:"reverse"});
  await page.goto(base+"/?module=projects");
  const three=[["最后一盏灯","path","推理板项目"],["已有名称优先","ordinary","普通项目"],["拆解·玻璃反光","reverse","逆向项目"]];
  const colors=[];
  for(const [name,kind,label] of three){
    const card=page.locator(`.project-kind-card[data-project-kind="${kind}"]:not([data-board-root])`).filter({has:page.getByText(name,{exact:true})});
    await card.getByText(label,{exact:true}).waitFor();
    const ink=await card.evaluate(el=>({color:getComputedStyle(el).borderInlineStartColor,width:getComputedStyle(el).borderInlineStartWidth}));
    assert.equal(ink.width,"4px");
    colors.push(ink.color);
  }
  assert.equal(new Set(colors).size,3);
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-三类项目配色.png"),clip:{x:0,y:0,width:1440,height:630},animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1440,height:960});
  await regular.hover();await brain.click();
  await dialog.getByLabel("项目名（选填）").fill("玻璃回声");
  await dialog.getByLabel("从这张板创建").selectOption("both");
  await dialog.getByRole("button",{name:"创建两项目并成组 →",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  const cluster=page.getByRole("region",{name:"推理板「玻璃回声」的关联项目",exact:true});
  await cluster.waitFor();
  const rootCard=cluster.locator("[data-board-root]");
  assert.ok(await rootCard.getByRole("heading",{name:"玻璃回声",exact:true}).isVisible());
  assert.equal(await rootCard.evaluate(el=>getComputedStyle(el).borderInlineStartWidth),"4px");
  await rootCard.getByRole("button",{name:"查看推理板",exact:true}).click();
  await dialog.getByText("已保存 · 只读",{exact:true}).waitFor();
  assert.equal(await dialog.getByLabel("项目名（选填）").inputValue(),"玻璃回声");
  assert.ok(await dialog.getByLabel("线索内容",{exact:true}).evaluate(el=>el.readOnly));
  assert.equal(await dialog.getByRole("button",{name:"开始连线",exact:true}).count(),0);
  assert.equal(await dialog.getByRole("button",{name:"创建两项目并成组 →",exact:true}).count(),0);
  await dialog.getByRole("button",{name:"← 返回创作项目",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  const reverseChild=cluster.locator('[data-branch-role="reverse"]');
  const creativeChild=cluster.locator('[data-branch-role="creative"]');
  assert.ok(await reverseChild.getByText("玻璃回声 · 逆向",{exact:true}).isVisible());
  assert.ok(await creativeChild.getByText("玻璃回声",{exact:true}).isVisible());
  const inset=async child=>(await child.locator(".project-kind-card").boundingBox()).x-(await cluster.boundingBox()).x;
  assert.ok(await inset(creativeChild)>await inset(reverseChild)+15,"creative child has a deeper visual inset");
  assert.equal(await reverseChild.evaluate(el=>getComputedStyle(el,"::after").borderBlockStartWidth),"1px");
  assert.equal(await creativeChild.evaluate(el=>getComputedStyle(el,"::after").borderBlockStartWidth),"1px");
  assert.equal(await projectCount(),originalCount+5);
  const projects=(await call("listProjects")).projects;
  const children=projects.filter(p=>p.name.startsWith("玻璃回声"));
  assert.equal(new Set(children.map(p=>p.creative_path_group_id)).size,1);
  for(const child of children){
    const data=await call("getProject",{id:child.id});
    assert.equal(data.versions[0].script,"");
    assert.equal(data.runs.counts.total,0);
  }
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-推理板关联项目.png"),clip:{x:0,y:0,width:1440,height:550},animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  // Second path: actual local resources, physical grouping, branch-specific handoff and a real registered artifact.
  await page.setViewportSize({width:1440,height:960});
  await regular.hover();await brain.click();
  await dialog.getByLabel("项目名（选填）").fill("无线电试映");
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  const wav=Buffer.concat([Buffer.from("524946462800000057415645666d74201000000001000100401f0000803e0000020010006461746104000000","hex"),Buffer.alloc(4)]);
  await dialog.getByLabel("钉上本地素材").setInputFiles([
    {name:"天线.png",mimeType:"image/png",buffer:png},
    {name:"资料.txt",mimeType:"text/plain",buffer:Buffer.from("能量在更小的角度内更集中。")},
    {name:"脉冲.wav",mimeType:"audio/wav",buffer:wav},
  ]);
  const paper=title=>dialog.locator("[data-path-card]").filter({has:page.getByText(title,{exact:true})});
  const material=dialog.getByRole("region",{name:"本地素材预览",exact:true});
  await paper("脉冲").click().catch(async error=>{
    console.error("Upload status:",await dialog.locator(".path-board-footer").innerText());
    console.error("Paper labels:",await dialog.locator("[data-path-card] strong").allTextContents());
    throw error;
  });
  await material.locator("audio").waitFor();
  await page.waitForFunction(()=>document.querySelector(".path-media audio")?.readyState>0);
  const stamp=async(kind,instruction)=>{
    const addStamp=dialog.getByText("添加用途",{exact:true});
    if(!(await dialog.getByLabel("印章用途").isVisible()))await addStamp.click();
    await dialog.getByLabel("印章用途").selectOption(kind);
    await dialog.getByLabel("印章说明（可选）").fill(instruction);
    await dialog.getByRole("button",{name:"盖印章",exact:true}).click();
  };
  await stamp("reverse","只拆脉冲切点，不复用录音");
  await paper("天线").click();
  await material.locator("img").evaluate(el=>el.decode());
  await dialog.getByLabel("页码或时间范围").fill("天线中央放大图");
  await paper("资料").click();
  assert.match(await dialog.getByLabel("线索内容",{exact:true}).inputValue(),/能量/);
  await dialog.getByLabel("页码或时间范围").fill("第 2 页");
  await dialog.getByRole("button",{name:"回形针打包",exact:true}).click();
  await dialog.getByLabel("纸叠名称").fill("天线参考");
  await dialog.getByRole("checkbox",{name:"夹入《天线》",exact:true}).check();
  await dialog.getByRole("checkbox",{name:"夹入《资料》",exact:true}).check();
  await dialog.getByRole("button",{name:"夹成一叠",exact:true}).click();
  const stack=dialog.locator("[data-path-bundle]");
  await stack.getByText("天线参考",{exact:true}).waitFor();
  await stamp("studio","影棚用，不进成片");
  await dialog.getByRole("button",{name:"展开纸叠",exact:true}).click();
  await dialog.getByRole("region",{name:"纸叠内容",exact:true}).getByRole("button",{name:"天线",exact:true}).waitFor();
  await paper("脉冲").click();
  await dialog.getByRole("button",{name:"开始连线",exact:true}).click();
  await stack.click();
  // Current selection remains the source.
  const relation=dialog.locator(".path-relation").filter({has:page.getByRole("button",{name:/天线参考/})});
  await relation.getByText("编辑关系",{exact:true}).click();
  await relation.getByLabel("关系类型").selectOption("requires");
  assert.ok(await relation.getByRole("button",{name:"保存关系",exact:true}).isDisabled());
  await relation.getByLabel("关系说明",{exact:true}).fill("切点表");
  await relation.getByRole("button",{name:"保存关系",exact:true}).click();
  await dialog.locator('[data-thread][data-relation="requires"]').waitFor({state:"attached"});
  await put("script","不等切点表，先讲信号为什么衰减。");
  await stamp("script","先搭主体结构");
  await page.setViewportSize({width:390,height:844});
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.setViewportSize({width:1440,height:960});
  await paper("脉冲").click();
  await dialog.locator(".path-wall").scrollIntoViewIfNeeded();
  if(process.env.DIRECTOR_PATH_PROOF)await page.screenshot({path:resolve(process.env.DIRECTOR_PATH_PROOF,"Forma-推理板素材印章关系.png"),animations:"disabled"});
  await dialog.getByLabel("从这张板创建").selectOption("both");
  await dialog.getByRole("button",{name:"创建两项目并成组 →",exact:true}).click();
  await dialog.waitFor({state:"hidden"});
  const newGroup=page.getByRole("region",{name:"推理板「无线电试映」的关联项目",exact:true});
  await newGroup.waitFor();
  await newGroup.getByRole("button",{name:"查看推理板",exact:true}).click();
  await stack.getByText("天线参考",{exact:true}).waitFor();
  assert.equal(await dialog.getByLabel("钉上本地素材").count(),0);
  await paper("资料").click();
  assert.equal(await dialog.getByLabel("页码或时间范围").inputValue(),"第 2 页");
  await dialog.getByRole("button",{name:"← 返回创作项目",exact:true}).click();
  const branches=(await call("listProjects")).projects.filter(p=>p.name.startsWith("无线电试映"));
  const creative=branches.find(p=>p.project_mode!=="reverse"),reverse=branches.find(p=>p.project_mode==="reverse");
  const start=cli("context","--project",String(creative.id));
  const reversePlan=cli("context","--project",String(reverse.id));
  assert.equal(start.stage,"awaiting_start");
  const tasks=plan=>Object.fromEntries(plan.creative_path_kickoff.work_order.tasks.map(task=>[task.title,task]));
  assert.equal(tasks(start)["文稿骨架"].state,"ready");
  assert.equal(tasks(start)["天线参考"].state,"waiting");
  assert.equal(tasks(reversePlan)["脉冲"].state,"ready");
  const reverseAsset=tasks(reversePlan)["脉冲"].asset;
  const downloaded=resolve(fixture,"original.wav");
  cli("board-asset","--id",reverseAsset.id,"--out",downloaded);
  assert.deepEqual(readFileSync(downloaded),wav);
  const outputFile=resolve(fixture,"切点表.txt");
  writeFileSync(outputFile,"00:01.000：第一次脉冲");
  const asset=cli("board-asset","--file",outputFile);
  cli("call","recordCreativePathOutput","--json",JSON.stringify({
    project_id:reverse.id,brief_revision:reversePlan.creative_path_kickoff.brief_revision,
    receipt:{source:tasks(reversePlan)["脉冲"].id,output:"切点表",asset},
  }));
  const unlocked=cli("context","--project",String(creative.id));
  assert.equal(tasks(unlocked)["天线参考"].state,"ready");
  assert.equal(tasks(unlocked)["天线参考"].wait_for[0].asset.id,asset.id);
  const created=cli("call","startCreativePathProject","--json",JSON.stringify({
    project_id:creative.id,brief_revision:start.creative_path.brief_revision,expected_version_id:start.creative_path.version_id,
    goal:"解释信号随距离衰减",script:"开场用控制车：不等进画面，观众先猜声音何时消失。",
  }));
  assert.equal(created.project_id,creative.id);
  assert.equal(created.applied,true);
  assert.equal(await projectCount(),originalCount+7);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,projectWrites:7,projectKindColors:colors,aiStartedSameProject:true,
    pairedBranches:children.length,richBoardAssetCount:3,realDependencyReleased:true,scenes:2,desktopRatio:edge.width/full.width,mobileWidth:390}));
}finally{await browser?.close();if(service.exitCode===null)service.kill();await stopped;}
