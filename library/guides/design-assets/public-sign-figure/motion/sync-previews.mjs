// Keep the standalone, file:// compatible HTML previews derived from the shared implementation.
import {readFileSync,writeFileSync} from 'node:fs';
const url=name=>new URL(name,import.meta.url);
const read=name=>readFileSync(url(name),'utf8');
const plain=name=>read(name).replace(/^import .*;\n/gm,'').replace(/^export /gm,'').trim();
const joints=plain('joints.mjs');
export function syncPreviews({check=false}={}){
 for(const [file,tag,source] of [
  ['dialogue-preview.html','JOINTS AND RIG',joints+'\n\n'+plain('rig.mjs')],
  ['running-preview.html','JOINTS',joints],
 ]){
  const before=read(file),start='// BEGIN GENERATED: '+tag+'\n',end='// END GENERATED: '+tag;
  const a=before.indexOf(start),b=before.indexOf(end,a+start.length);
  if(a<0||b<0)throw Error('Missing standalone preview markers: '+file);
  const after=before.slice(0,a+start.length)+source+'\n'+before.slice(b);
  if(after!==before){
   if(check)throw Error('Preview out of date: '+file+'; run node sync-previews.mjs');
   writeFileSync(url(file),after);
  }
 }
}
if(process.argv[1]) {
 const { resolve }=await import('node:path');
 const { fileURLToPath }=await import('node:url');
 if(resolve(process.argv[1])===fileURLToPath(import.meta.url))syncPreviews({check:process.argv.includes('--check')});
}
