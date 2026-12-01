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
 const m=JSON.parse(model.stdout); assert.ok(m.boneNames.includes('leftLowerArm')&&m.skins>0);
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
 const action=JSON.parse(await readFile('integrations/humanoid-rig/action.json','utf8'));
 const bad=join(d,'bad.json');
 await writeFile(bad,JSON.stringify({...action,bend:[1,.45,-.14]}));
 const notWritten=join(d,'not-written.json');
 const reject=cli('bake','--action',bad,'--out',notWritten);
 assert.equal(reject.status,1,reject.stderr);
 assert.match(reject.stdout,/肘部抬到肩部以上/);
 await assert.rejects(readFile(notWritten));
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
 await page.getByRole('button',{name:'播放',exact:true}).click();
 await page.waitForFunction(()=>Number(document.querySelector('#seek').value)>.08);
 await page.getByRole('button',{name:'暂停',exact:true}).click();
 await page.locator('#seek').fill('7.3'); await page.locator('#seek').dispatchEvent('input');
 assert.match(await page.locator('#shot').innerText(),/斜侧面/);
 await page.getByRole('button',{name:'检查接触'}).click();
 assert.match(await page.locator('#status').innerText(),/501/);
 console.log(JSON.stringify({ok:true,report,negativeCases:['肘部外翻','拒绝覆盖已有文件'],preview:'播放、暂停、时间轴、检查接触'},null,2));
} finally {
 await browser?.close();
 if(server?.exitCode===null){server.kill();await once(server,'exit');}
 await rm(d,{recursive:true,force:true});
}
