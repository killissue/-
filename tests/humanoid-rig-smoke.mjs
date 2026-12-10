import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chromium } from 'playwright';

const d=await mkdtemp(join(tmpdir(),'director-rig-'));
const cli=(...args)=>spawnSync(process.execPath,['scripts/humanoid-rig.mjs',...args],{encoding:'utf8',timeout:60000});
const browserOpts=process.env.DIRECTOR_RIG_BROWSER?{executablePath:process.env.DIRECTOR_RIG_BROWSER}:process.platform==='win32'?{channel:'msedge'}:{};
let server,browser;
try {
 const model=cli('inspect'); assert.equal(model.status,0,model.stderr);
 const m=JSON.parse(model.stdout); assert.equal(m.name,'矿芽 · Brick Miner'); assert.ok(m.boneNames.includes('leftLowerArm')&&m.skins>0);
 const vrm=await readFile('integrations/humanoid-rig/models/kuangya-miner.vrm');
 const spec=JSON.parse(vrm.subarray(20,20+vrm.readUInt32LE(12)));
 const map=spec.extensions.VRMC_vrm.humanoid.humanBones;
 const offset=bone=>spec.nodes[map[bone].node].translation;
 // Source neutral pose: torso-to-head .70, hips .68 above floor, shoulders ±.397; one scale for all.
 const S=.77;
 const chain=(...keys)=>keys.reduce((sum,k)=>sum+offset(k)[1],0);
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} ≠ ${b}`);
 close(offset('hips')[1],.68*S);
 close(chain('spine','chest','upperChest','neck','head')-chain('spine','chest'),.70*S);
 close(offset('leftShoulder')[0]+offset('leftUpperArm')[0],.397*S);

 assert.equal(cli('install-demo').status,1);
 const out=join(d,'poses.json');
 const bake=cli('bake','--out',out); assert.equal(bake.status,0,bake.stderr);
 const report=JSON.parse(bake.stdout);
 assert.equal(report.externalRequests,0);
 assert.equal(report.tuned.below,501);
 assert.ok(report.baseline.lateral>report.tuned.lateral*2);
 const clip=JSON.parse(await readFile(out,'utf8'));
 assert.equal(clip.frames.length,121);
 assert.equal(clip.frames.at(-1).time,5);
 assert.equal(clip.modelSha256,m.sha256);
 assert.notDeepEqual(clip.frames[0].bones.leftLowerArm,clip.frames[60].bones.leftLowerArm);
 const action=JSON.parse(await readFile('integrations/humanoid-rig/action-kuangya.json','utf8'));
 const bad=join(d,'bad.json');
 await writeFile(bad,JSON.stringify({...action,bend:[1,.45,-.14]}));
 const notWritten=join(d,'not-written.json');
 const reject=cli('bake','--action',bad,'--out',notWritten);
 assert.equal(reject.status,1,reject.stderr);
 assert.match(reject.stdout,/肘部抬到肩部以上/);
 await assert.rejects(readFile(notWritten));
 // A finite, well-formed target can still lie outside the miner's arm reach.
 const farAction=join(d,'unreachable-kuangya.json'), farOutput=join(d,'unreachable-poses.json');
 await writeFile(farAction,JSON.stringify({...action,lift:[action.lift[0],2,action.lift[2]]}));
 const far=cli('bake','--action',farAction,'--out',farOutput);
 assert.equal(far.status,1,far.stderr);
 const farReport=JSON.parse(far.stdout);
 assert.equal(farReport.ok,false);
 assert.ok(farReport.tuned.wristError>.002);
 assert.ok(farReport.issues.includes('手腕或杯子错位超过 2 mm'));
 await assert.rejects(readFile(farOutput),{code:'ENOENT'});
 const sentinel=join(d,'existing.json');
 await writeFile(sentinel,'keep');
 const overwrite=cli('bake','--out',sentinel); assert.equal(overwrite.status,1);
 assert.equal(await readFile(sentinel,'utf8'),'keep');
 server=spawn(process.execPath,['scripts/humanoid-rig.mjs','preview'],{stdio:['ignore','pipe','inherit']});
 const url=String((await once(server.stdout,'data'))[0]).trim();
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
 assert.equal((await fetch(new URL('runtime/server.ts',url))).status,404);
 browser=await chromium.launch({...browserOpts,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const page=await browser.newPage({viewport:{width:980,height:620}});
 await page.goto(url);
 await page.waitForFunction(()=>window.frame);
 assert.match(await page.locator('#model-name').innerText(),/矿芽 · Brick Miner/);
 assert.ok(await page.evaluate(()=>['注塑蜂蜜黄','青松绿工服','软桃色 ABS','暖白灯罩'].every(name=>window.rigMaterialNames.includes(name))),'矿芽的标志性材质未加载');
 await page.getByRole('button',{name:'播放',exact:true}).click();
 await page.waitForFunction(()=>Number(document.querySelector('#seek').value)>.08);
 await page.getByRole('button',{name:'暂停',exact:true}).click();
 await page.locator('#seek').fill('7.3'); await page.locator('#seek').dispatchEvent('input');
 assert.match(await page.locator('#shot').innerText(),/斜侧面/);
 await page.getByRole('button',{name:'检查接触'}).click();
 assert.match(await page.locator('#status').innerText(),/501/);
 if(process.env.DIRECTOR_RIG_SCREENSHOT)await page.screenshot({path:process.env.DIRECTOR_RIG_SCREENSHOT});
 console.log(JSON.stringify({ok:true,report,negativeCases:['肘部外翻','取放目标超出臂长','拒绝覆盖已有文件'],preview:'播放、暂停、时间轴、检查接触'},null,2));
} finally {
 await browser?.close();
 if(server?.exitCode===null){server.kill();await once(server,'exit');}
 await rm(d,{recursive:true,force:true});
}
