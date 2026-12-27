import * as T from "three";
import {GLTFExporter} from "three/addons/exporters/GLTFExporter.js";
import {mergeGeometries} from "three/addons/utils/BufferGeometryUtils.js";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
if(!globalThis.FileReader)globalThis.FileReader=class { async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.();} async readAsDataURL(blob){this.result="data:"+blob.type+";base64,"+Buffer.from(await blob.arrayBuffer()).toString("base64");this.onloadend?.();}};
const basic=(color,opts={})=>new T.MeshBasicMaterial({color,...opts});
const matte=(color,opts={})=>new T.MeshStandardMaterial({color,roughness:1,...opts});
const mesh=(g,m,x=0,y=0,z=0,sx=1,sy=1,sz=1)=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);o.scale.set(sx,sy,sz);return o;};
const sphere=new T.SphereGeometry(1,16,10),cyl=new T.CylinderGeometry(1,1,1,18),cone=new T.ConeGeometry(1,1,8),ring=new T.TorusGeometry(1,.065,6,24);
let seed=23;const rnd=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
const meadow=new T.Group(),batches=new Map();
function add(g,m,x,y,z,sx,sy,sz,turn=0,tilt=0){const d=mesh(g,m,x,y,z,sx,sy,sz);d.rotation.set(0,turn,tilt);d.updateMatrix();const geo=g.clone().applyMatrix4(d.matrix);const list=batches.get(m)||[];list.push(geo.index?geo:geo);batches.set(m,list);}
const path=basic("#817567"),edge=basic("#344d47"),grasses=["#26443f","#31584b","#536b54","#496258"].map(x=>basic(x)),trunk=basic("#323f3e"),trees=["#264341","#23403f","#35554d"].map(x=>basic(x));
function ribbon(width,y,m){const vertices=[],indices=[];for(let i=0;i<=60;i++){const x=-13+i*.45,z=.2+.9*Math.sin(x*.12+.2);vertices.push(x,y,z-width,x,y,z+width);if(i<60){const a=i*2;indices.push(a,a+1,a+2,a+1,a+3,a+2)}}const geo=new T.BufferGeometry();geo.setAttribute("position",new T.Float32BufferAttribute(vertices,3));geo.setIndex(indices);geo.computeVertexNormals();meadow.add(new T.Mesh(geo,m));}
ribbon(1.12,.016,edge);ribbon(.84,.025,path);
for(let i=0;i<320;i++){const x=-12+rnd()*24,z=-10+rnd()*15,mid=.2+.9*Math.sin(x*.12+.2);if(Math.abs(z-mid)<1.03||Math.abs(x)<1.1&&Math.abs(z)<2)continue;const h=.1+rnd()*.28;add(cone,grasses[i%4],x,h/2,z,.035+rnd()*.045,h,.04,rnd()*Math.PI,(rnd()-.5)*.55);}
for(let i=0;i<25;i++){const x=-15+rnd()*30,z=-6-rnd()*10,ht=1.5+rnd()*3.2;add(cyl,trunk,x,ht*.4,z,.08,ht*.8,.08);for(let j=0;j<3;j++)add(cone,trees[i%3],x,ht*(.55+j*.19),z,.7*(1-j*.19),ht*.64,.65*(1-j*.17),i*.7);}
for(let i=0;i<14;i++){const x=-15+rnd()*30,z=-4-rnd()*7;add(sphere,trees[i%3],x,.17,z,.4+rnd()*.8,.25+rnd()*.4,.4+rnd()*.6);}
const hillm=[basic("#28454d"),basic("#304e55"),basic("#213b49")];for(let i=0;i<9;i++){add(sphere,hillm[i%3],-21+i*5.2,0,-21-(i%3)*3,5.8,2.2+i%4*.55,3.5);}
for(const [m,list] of batches)meadow.add(new T.Mesh(mergeGeometries(list,false),m));
const moon=basic("#ded9ac");meadow.add(mesh(sphere,moon,-6.8,6.1,-20,1.05,1.05,.3));const star=basic("#81949a");for(let i=0;i<55;i++){const x=-23+rnd()*46,y=4+rnd()*11;if(Math.hypot(x+6.8,y-6.1)<1.3)continue;meadow.add(mesh(sphere,star,x,y,-23,.022+rnd()*.03,.022,.022));}
const stump=new T.Group();stump.add(mesh(cyl,matte("#554f42"),0,.37,0,.47,.74,.47));stump.add(mesh(cyl,matte("#a68c64"),0,.745,0,.47,.025,.47));
const jar=new T.Group(),glass=basic("#a4d1cb",{transparent:true,opacity:.17,side:T.DoubleSide,depthWrite:false}),rim=matte("#75958d"),shine=basic("#c1ddd1",{transparent:true,opacity:.58});
jar.add(mesh(new T.CylinderGeometry(.235,.255,.47,28,1,true),glass,0,.245,0));
jar.add(mesh(cyl,glass,0,.012,0,.255,.024,.255));
for(const y of [.03,.47]){const t=mesh(ring,rim,0,y,0,.24,.24,.24);t.rotation.x=Math.PI/2;jar.add(t);}
jar.add(mesh(new T.BoxGeometry(.035,.32,.012),shine,-.15,.24,.18));
const lid=new T.Group();lid.add(mesh(cyl,matte("#84644a"),0,.025,0,.267,.058,.267));lid.add(mesh(cyl,matte("#c2a57a"),0,.058,0,.12,.036,.12));
const fly=new T.Group(),gold=basic("#fff4af"),gold2=basic("#f7bc4d"),halo=basic("#f2cf62",{transparent:true,opacity:.15,depthWrite:false});fly.add(mesh(sphere,gold,0,0,0,.055,.055,.055));fly.add(mesh(sphere,gold2,0,0,0,.075,.075,.075));fly.add(mesh(sphere,halo,0,0,0,.15,.15,.15));fly.add(mesh(sphere,basic("#e9e1aa"),-.075,.037,0,.072,.022,.038));fly.add(mesh(sphere,basic("#e9e1aa"),.075,.037,0,.072,.022,.038));
export async function buildAssets(out){const assets={meadow,stump,jar,lid,fly};for(const [id,obj] of Object.entries(assets)){const data=await new GLTFExporter().parseAsync(obj,{binary:true,onlyVisible:true});await writeFile(join(out,id+".glb"),Buffer.from(data));}return Object.keys(assets);}
