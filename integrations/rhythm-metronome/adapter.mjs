import {readFileSync,statSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {planCues,clicks} from './engine.mjs';
import {clickWav} from './click-wav.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
try{
 const [cmd,...args]=process.argv.slice(2);
 if(cmd==='probe'&&!args.length){console.log(JSON.stringify({ready:true,version:'0.1.0',engine:'existing rhythm-metronome'}));}
 else{
  if(cmd!=='render'||args.length!==4||args[0]!=='--input'||args[2]!=='--output')throw Error('usage: probe | render --input plan.json --output NEW_DIR');
  if(!statSync(args[1]).isFile()||statSync(args[1]).size>524288)throw Error('invalid input file');
  const raw=readFileSync(args[1]),config=JSON.parse(raw);
  if(!config||typeof config!=='object'||Array.isArray(config)||config.durationMs>60000||config.sampleRate>48000||Array.isArray(config.cues)&&config.cues.length>1000)throw Error('adapter audio budget: 60 seconds / 48 kHz / 1000 cues');
  const plan=planCues(config),events=clicks(plan,{includeCues:true});
  if(events.length>2000)throw Error('too many click events');
  if(plan.cues.some(c=>['locked','protected','missing-anchor'].includes(c.status)&&c.deltaMs!==0))throw Error('protected cue moved');
  if(JSON.stringify(planCues(config))!==JSON.stringify(plan))throw Error('nondeterministic plan');
  const data=JSON.stringify(plan,null,2)+'\n',wav=Buffer.from(clickWav(plan,events));
  if(wav.readUInt32LE(24)!==plan.sampleRate||wav.readUInt32LE(40)!==Math.ceil(plan.durationMs*plan.sampleRate/1000)*2||wav.length!==44+wav.readUInt32LE(40))throw Error('malformed WAV');
  const out=resolve(args[3]);if(existsSync(out))throw Error('output must be new');mkdirSync(out);writeFileSync(resolve(out,'timing-table.json'),data,{flag:'wx'});writeFileSync(resolve(out,'click.wav'),wav,{flag:'wx'});
  const evidence={schema:'forma-rhythm-evidence/v1',version:'0.1.0',inputSha256:sha(raw),repeatPlanIdentical:true,protectedCuesUnchanged:true,points:plan.points.length,cues:plan.cues.length,sampleRate:plan.sampleRate,sampleCount:wav.readUInt32LE(40)/2,artifacts:{timingTable:{path:'timing-table.json',sha256:sha(data)},wav:{path:'click.wav',sha256:sha(wav)}}};writeFileSync(resolve(out,'evidence.json'),JSON.stringify(evidence,null,2),{flag:'wx'});console.log(JSON.stringify(evidence));
 }
}catch(e){console.error(e.message);process.exitCode=1;}
