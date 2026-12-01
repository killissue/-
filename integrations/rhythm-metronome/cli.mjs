import {readFileSync,writeFileSync} from 'node:fs';
import {planCues,clicks} from './engine.mjs';
import {clickWav} from './click-wav.mjs';
import {demos} from './demo.mjs';
try{
 const [input,json,wav,...rest]=process.argv.slice(2);
 if(!input||!json||rest.length)throw Error("node cli.mjs demo:free|demo:live|demo:marks|自有输入.json 输出.json [点击轨.wav]");
 const config=input.startsWith("demo:")?demos[input.slice(5)]:JSON.parse(readFileSync(input,"utf8"));
 const plan=planCues(config);
 if(wav)writeFileSync(wav,new Uint8Array(clickWav(plan,clicks(plan,{includeCues:true}))),{flag:"wx"});
 writeFileSync(json,JSON.stringify(plan,null,2)+"\n",{flag:"wx"});
 console.log(plan.points.length+" 处参考，"+plan.cues.length+" 条音效建议");
}catch(e){console.error(e.message);process.exitCode=1;}
