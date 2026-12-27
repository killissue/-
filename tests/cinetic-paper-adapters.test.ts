import {test,expect} from 'bun:test';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const py=process.env.DIRECTOR_CINETIC_PYTHON||'python';
const cin='integrations/cinetic-studio/cli.py',paper='integrations/paper-shader/cli.mjs';
test.skipIf(spawnSync(py,['--version']).status!==0)('Cinetic Studio is verified guidance, not an execution claim',()=>{
 const data=JSON.parse(execFileSync(py,[cin,'probe','studio'],{encoding:'utf8'}));
 expect(data.ready).toBe(true);expect(data.filesVerified).toBe(25);expect(data.executesVideo).toBe(false)
});
test('Paper rejects unknown or unsafe parameters, without an output',()=>{
 const d=mkdtempSync(join(tmpdir(),'forma-paper-'));
 try{
  const file=join(d,'p.json'),out=join(d,'output');
  writeFileSync(file,JSON.stringify({schema:'forma-paper-shader/v1',mode:'tear',seconds:2,leftAmplitude:.035,rightAmplitude:.188,script:'bad'}));
  const r=spawnSync(process.execPath,[paper,'render','--input',file,'--output',out],{encoding:'utf8'});
  expect(r.status).not.toBe(0);expect(existsSync(out)).toBe(false);
 }finally{rmSync(d,{recursive:true,force:true})}
});
test.skipIf(!process.env.FORMA_PAPER_CHROMIUM)('Paper runs actual WebGL2 and repeats a sample',()=>{
 const data=JSON.parse(execFileSync('node',[paper,'probe'],{encoding:'utf8'}));
 expect(data.ready).toBe(true);expect(data.renderer).toBe('webgl2');expect(data.width).toBe(960)
},30000);
test.skipIf(!process.env.FORMA_CINETIC_TEST_FX)('Cinetic FX executes both native methods, verifies PNG and rejects overwrite',()=>{
 const d=mkdtempSync(join(tmpdir(),'forma-cinetic-'));
 try{
  execFileSync(py,['-c',"import cv2,numpy as n,sys; cv2.imwrite(sys.argv[1],n.zeros((32,48,3),n.uint8));cv2.imwrite(sys.argv[2],n.full((32,48,3),90,n.uint8))",join(d,'a.png'),join(d,'b.png')]);
  for(const effect of ['split','coarse-cut']){
   const out=join(d,effect),args=[cin,'render','--before',join(d,'a.png'),'--after',join(d,'b.png'),'--frames','5','--effect',effect,'--output',out];
   const r=JSON.parse(execFileSync(py,args,{encoding:'utf8'}));
   expect(r.frames).toBe(5);expect(r.endpointPixelsExact).toBe(true);expect(r.repeatedTimeExact).toBe(true);
   const previous=readFileSync(join(out,'receipt.json'));
   expect(spawnSync(py,args).status).not.toBe(0);expect(readFileSync(join(out,'receipt.json'))).toEqual(previous)
  }
 }finally{rmSync(d,{recursive:true,force:true})}
},30000)
