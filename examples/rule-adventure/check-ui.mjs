// Optional verified UI path: real local application + isolated project data.
// The request is observed and deliberately answered with a local/no-model
// result; never sends the user's manuscript to an online model.
import {spawn} from "node:child_process";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {chromium} from "playwright";
import {controlAuthHeaders} from "../../scripts/lib/control-auth.mjs";
const out=resolve(process.argv[2]??"work/rule-adventure"),port=18749,base="http://127.0.0.1:"+port;
const service=spawn(process.env.DIRECTOR_TEST_BUN||resolve("node_modules/.bin/bun"),["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:resolve(out,"native-project"),DIRECTOR_DELIVERABLES_DIR:resolve(out,"native-deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="";service.stderr.on("data",x=>logs+=x);service.stdout.on("data",x=>logs+=x);
let browser;
try{
 for(let i=0;i<80;i++){const health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(health?.pid===service.pid)break;if(i===79)throw Error("service unavailable\n"+logs);await delay(150)}
 const call=async(action,args={})=>{const r=await fetch(base+"/actions",{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify({action,args})});const j=await r.json();assert.ok(j.ok,j.error);return j.data};
 const pref=await call("getPreferences");
 await call("updatePreferences",{patch:{default_rewrite_skill:"rule-adventure-draft"}});
 const context=await fetch(base+"/api/first-draft",{method:"POST",headers:await controlAuthHeaders(base,{"content-type":"application/json"}),body:JSON.stringify({operation:"context"})}).then(r=>r.json());
 assert.equal(context.data.skill.slug,"rule-adventure-draft");assert.equal(context.data.skill.source,"installed");
 await call("updatePreferences",{patch:{default_rewrite_skill:pref.preferences.default_rewrite_skill}});
 browser=await chromium.launch({headless:true,executablePath:process.env.DIRECTOR_DEBUG_BROWSER,args:["--no-sandbox"]});
 const page=await browser.newPage({viewport:{width:1440,height:960}});const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base+"/?module=projects&project=1",{waitUntil:"domcontentloaded"});
 const editor=page.getByRole("region",{name:"文案编辑",exact:true});
 await editor.locator(".rewrite-skill-picker summary").click();
 const picker=editor.getByRole("combobox",{name:"本次改写 Skill"});
 await picker.locator('option[value="rule-adventure-draft"]').waitFor({state:"attached"});
 assert.equal(await picker.locator('option[value="rewrite-video-draft"]').count(),1);
 await picker.selectOption("rule-adventure-draft");
 await page.screenshot({path:resolve(out,"skill-picker.png")});
 // Localized UI route selected as existing integration; no request to online model.
 const textNode=editor.locator("[data-text-start]").first();
 await textNode.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);document.dispatchEvent(new Event("selectionchange"))});
 let payload;
 await page.route("**/api/text-assist",async r=>{payload=r.request().postDataJSON();await r.fulfill({json:{ok:true,data:{source:"local",findings:[],rewrite:null,changes:[],notice:"验证：未调用在线模型。"}}})});
 await editor.getByRole("button",{name:"生成改写草稿",exact:true}).click();
 await page.waitForFunction(()=>document.body.innerText.includes("未调用在线模型"));
 assert.ok(payload?.selection_skill_slugs?.includes("rule-adventure-draft"));
 assert.equal(payload.mode,"rewrite");
 assert.equal(errors.length,0);
 await writeFile(resolve(out,"ui-evidence.json"),JSON.stringify({firstDraftContextActual:true,selectionDropdown:true,oldSkillStillPresent:true,requestIncludesSkill:true,onlineModelCalled:false,errors},null,2));
 console.log("PASS actual first-draft context / registered UI skill / outgoing request");
}finally{await browser?.close();service.kill()}
