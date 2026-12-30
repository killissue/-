import assert from "node:assert/strict";

// Existing dashboard and real local action service, no simulated requests.
export async function checkSemanticManagement(page,call,screenshot){
 const region=page.getByRole("region",{name:"语义管理"});
 await region.waitFor({state:"hidden"});
 await page.getByRole("button",{name:"试制与复测",exact:true}).click();
 await region.waitFor();
 await region.locator("summary").click();
 await region.getByRole("button",{name:"写稿技能",exact:true}).click();
 await region.getByLabel("管理写稿技能").selectOption("new");
 await region.getByLabel("写稿技能名称").fill("冒烟写作法");
 await region.getByLabel("写稿技能提示").fill("先写具体动作与后果。");
 await region.getByRole("button",{name:"保存写稿技能",exact:true}).click();
 await region.getByRole("status").filter({hasText:"已保存"}).waitFor();
 const saved=(await call("getSemanticCatalog")).writing_skills.find(s=>s.label==="冒烟写作法");
 assert(saved?.id);
 await region.getByRole("button",{name:"项目类别",exact:true}).click();
 await region.getByLabel("管理项目类别").selectOption("new");
 await region.getByLabel("类别名称").fill("冒烟类别");
 await region.getByLabel("基础片型").selectOption("creative-short");
 await region.getByLabel("类别总提示").fill("先让动作本身产生韵律。");
 await region.getByLabel("阶段提示词").fill("写稿阶段：写出可见变化。");
 await region.getByLabel("冒烟写作法").check();
 await region.getByRole("button",{name:"保存类别",exact:true}).click();
 await region.getByRole("status").filter({hasText:"已保存"}).waitFor();
 const category=(await call("getSemanticCatalog")).categories.find(c=>c.label==="冒烟类别");
 assert.equal(category?.writing_skill_ids[0],saved.id);
 assert.equal(category?.general_prompt,"先让动作本身产生韵律。");
 if(screenshot)await region.screenshot({path:screenshot});
 await page.getByRole("button",{name:"正式制作",exact:true}).click();
 await region.waitFor({state:"hidden"});
 return category.id;
}
