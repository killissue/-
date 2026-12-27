import {fileURLToPath} from 'node:url';
import {readFileSync,statSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {z} from 'zod';
const sha=x=>createHash('sha256').update(x).digest('hex');
const num=(a,b)=>z.number().finite().min(a).max(b);
const xy=z.object({x:num(-2000,2000),y:num(-2000,2000)}).strict();
const id=z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);
const planSchema=z.object({schema:z.literal('forma-matter-plan/v1'),frames:z.number().int().min(1).max(1800),gravity:xy,bodies:z.array(z.object({id,x:num(-2000,2000),y:num(-2000,2000),width:num(1,1000),height:num(1,1000),static:z.boolean().default(false),restitution:num(0,1).default(.5),density:num(.0001,.1).default(.001),angle:num(-7,7).default(0),velocity:xy.default({x:0,y:0})}).strict()).min(1).max(32),constraints:z.array(z.object({body:id,anchor:xy,length:num(5,1000),stiffness:num(.01,1)}).strict()).max(16).default([])}).strict();
function load(){const root=process.env.FORMA_MATTER_NODE_MODULES; if(root&&!isAbsolute(root))throw Error('FORMA_MATTER_NODE_MODULES must be absolute');const require=createRequire(root?resolve(root,'../package.json'):import.meta.url);const m=require('matter-js');if(m.version!=='0.20.0')throw Error('expected Matter.js 0.20.0'); return m;}
export function prepare(p){p=planSchema.parse(p);const ids=new Set(p.bodies.map(b=>b.id));if(ids.size!==p.bodies.length||p.constraints.some(c=>!ids.has(c.body)))throw Error('duplicate or unknown body');return p;}
export function simulate(m,p){const e=m.Engine.create({gravity:{x:p.gravity.x,y:p.gravity.y,scale:.001}}),bodyMap=new Map(),events=[],frames=[],errors=[];let frame=0;
 for(const b of p.bodies){const x=m.Bodies.rectangle(b.x,b.y,b.width,b.height,{isStatic:b.static,restitution:b.restitution,density:b.density,angle:b.angle,label:b.id});if(!b.static)m.Body.setVelocity(x,b.velocity);bodyMap.set(b.id,x);m.Composite.add(e.world,x);}
 for(const c of p.constraints)m.Composite.add(e.world,m.Constraint.create({bodyB:bodyMap.get(c.body),pointA:c.anchor,length:c.length,stiffness:c.stiffness}));
 m.Events.on(e,'collisionStart',ev=>{for(const pair of ev.pairs)events.push({frame,a:pair.bodyA.label,b:pair.bodyB.label});});
 for(frame=0;frame<p.frames;frame++){m.Engine.update(e,1000/60);frames.push({frame,bodies:[...bodyMap].map(([id,b])=>({id,x:b.position.x,y:b.position.y,angle:b.angle,vx:b.velocity.x,vy:b.velocity.y}))});errors.push(p.constraints.map(c=>Math.abs(m.Vector.magnitude(m.Vector.sub(bodyMap.get(c.body).position,c.anchor))-c.length)));}
 if(frames.some(f=>f.bodies.some(b=>Object.values(b).slice(1).some(v=>!Number.isFinite(v)))))throw Error('nonfinite physics result');
 return {frames,events,errors};}
async function main(){const [cmd,...args]=process.argv.slice(2);if(cmd==='probe'&&!args.length){try{console.log(JSON.stringify({ready:true,version:load().version}));}catch(e){console.log(JSON.stringify({ready:false,error:e.message}));}return;}
 if(cmd!=='render'||args.length!==4||args[0]!=='--input'||args[2]!=='--output')throw Error('usage: probe | render --input plan.json --output NEW_DIR');
 const m=load();if(!statSync(args[1]).isFile()||statSync(args[1]).size>65536)throw Error('invalid input file');const raw=readFileSync(args[1]);const p=prepare(JSON.parse(raw));const a=simulate(m,p),b=simulate(m,p);if(JSON.stringify(a)!==JSON.stringify(b))throw Error('fixed step appears nondeterministic');const out=resolve(args[3]);if(existsSync(out))throw Error('output must be new');mkdirSync(out);const products={motionTrack:['motion-track.json',JSON.stringify({fps:60,frames:a.frames,constraintErrors:a.errors})],contactEvents:['contact-events.json',JSON.stringify(a.events)]};const artifacts={};for(const [k,[file,data]] of Object.entries(products)){writeFileSync(resolve(out,file),data,{flag:'wx'});artifacts[k]={path:file,sha256:sha(data)};}const evidence={schema:'forma-matter-evidence/v1',version:m.version,inputSha256:sha(raw),artifacts,frames:a.frames.length,collisions:a.events.length,repeatIdentical:true,maxConstraintError:Math.max(0,...a.errors.flat())};writeFileSync(resolve(out,'evidence.json'),JSON.stringify(evidence,null,2),{flag:'wx'});console.log(JSON.stringify(evidence));}
if(process.argv[1]&&resolve(process.argv[1])===resolve(fileURLToPath(import.meta.url)))main().catch(e=>{console.error(e.message);process.exitCode=1;});
