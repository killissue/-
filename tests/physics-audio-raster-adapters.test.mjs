import {test} from 'bun:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {prepare} from '../integrations/matter-js/cli.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
function run(exe,args,ok=true){const r=spawnSync(exe,args,{encoding:'utf8',timeout:120000});assert.equal(r.status===0,ok,r.stderr);return r;}
function tmp(fn){const root=mkdtempSync(join(tmpdir(),'forma-opt-'));try{fn(root);}finally{rmSync(root,{recursive:true,force:true});}}
test('Matter rejects unknown body, duplicate id and user code',()=>{
 const p=JSON.parse(readFileSync('integrations/matter-js/sample.json'));assert.equal(prepare(p).frames,150);
 assert.throws(()=>prepare({...p,evil:'process.exit()'}));
 assert.throws(()=>prepare({...p,bodies:[p.bodies[0],p.bodies[0]]}));
 assert.throws(()=>prepare({...p,constraints:[{body:'lost',anchor:{x:0,y:0},length:10,stiffness:1}]}));
});
test('existing rhythm adapter preserves hashes, protects sync and rejects output overwrite',()=>tmp(root=>{
 const out=join(root,'output'),args=['integrations/rhythm-metronome/adapter.mjs','render','--input','integrations/rhythm-metronome/examples/off-grid.json','--output',out];
 run(process.execPath,args);const e=JSON.parse(readFileSync(join(out,'evidence.json')));assert.equal(e.protectedCuesUnchanged,true);assert.equal(e.repeatPlanIdentical,true);assert.equal(e.sampleCount,576000);assert.equal(sha(readFileSync(join(out,e.artifacts.wav.path))),e.artifacts.wav.sha256);run(process.execPath,args,false);
}));
test.skipIf(!process.env.FORMA_MATTER_NODE_MODULES)('Matter actual CLI (optional pinned runtime)',()=>tmp(root=>{
 const out=join(root,'output');run(process.execPath,['integrations/matter-js/cli.mjs','render','--input','integrations/matter-js/sample.json','--output',out]);
 const e=JSON.parse(readFileSync(join(out,'evidence.json'))),t=JSON.parse(readFileSync(join(out,e.artifacts.motionTrack.path)));
 assert.equal(e.frames,150);assert.equal(e.repeatIdentical,true);assert.ok(e.collisions>0);assert.ok(e.maxConstraintError<1);
 assert.ok(t.frames.some(f=>f.bodies.some(b=>b.id==='card'&&b.vy<0)));
}));
test.skipIf(!process.env.FORMA_TONE_NODE_MODULES)('Tone actual offline WAV (optional pinned runtime)',()=>tmp(root=>{
 const out=join(root,'output');run(process.execPath,['integrations/tone-js/cli.mjs','render','--input','integrations/tone-js/sample.json','--output',out]);const e=JSON.parse(readFileSync(join(out,'evidence.json')));assert.equal(e.sampleCount,72000);assert.equal(e.sampleRate,48000);assert.ok(e.startOffsetsMs.every(x=>Math.abs(x)<3));assert.equal(sha(readFileSync(join(out,'effects.wav'))),e.artifacts.wav.sha256);
}));
test.skipIf(process.env.FORMA_RASTER_TEST!=='1')('Pillow actual compositing (optional runtime)',()=>tmp(root=>{
 const input=join(root,'input'),out=join(root,'out'),cli='integrations/procedural-raster/cli.py';
 run('python',[cli,'sample','--output',input]);run('python',[cli,'render','--input',join(input,'plan.json'),'--output',out]);const e=JSON.parse(readFileSync(join(out,'evidence.json')));assert.equal(e.decodeVerified,true);assert.equal(e.video.nb_read_frames,'72');assert.equal(sha(readFileSync(join(out,'scene.mp4'))),e.artifacts.mp4.sha256);
 let p=JSON.parse(readFileSync(join(input,'plan.json')));p.layers[0].file='../secret.png';const bad=join(root,'bad.json');writeFileSync(bad,JSON.stringify(p));run('python',[cli,'render','--input',bad,'--output',join(root,'rejected')],false);assert.equal(existsSync(join(root,'rejected')),false);
}));
