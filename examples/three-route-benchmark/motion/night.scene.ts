// Forma original benchmark | 把光还给夜晚 | Graphic narrative, 4 shots.
// Geometry is authored separately; actual frame/exposure/cut clock from Forma film.
import {film} from "../../../client/src/motion/render";
import {progress} from "../../../shared/press-motion";
import {compileStoryRouteClock} from "../../../shared/story-route-clock";
import eventTrack from "../event-track.json";
import bindings from "../route-bindings.json";
const routeClock=compileStoryRouteClock(eventTrack,bindings,"motion");
type StoryState=ReturnType<typeof routeClock.shared.at>["state"];
type C=CanvasRenderingContext2D;
const W=1280,H=720, TAU=Math.PI*2;
const pal={night:'#132c3b',dark:'#0f2432',hill:'#1d4550',hill2:'#24555c',ground:'#326469',teal:'#65b7b0',cream:'#e5e8ca',gold:'#ffdb79',light:'#ffedaa',sand:'#466f70',skin:'#dfb494',skinlight:'#f4ccaa',hair:'#25313b',red:'#c9695e',coat:'#6dbfb2',pant:'#394953'};
const clamp=(v:number)=>Math.max(0,Math.min(1,v));
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const ease=(t:number,a:number,b:number)=>progress(t,a,b,'sm');
const sin=Math.sin,cos=Math.cos;
function fill(c:C,color:string){c.fillStyle=color}
function circle(c:C,x:number,y:number,r:number,col:string){fill(c,col);c.beginPath();c.arc(x,y,r,0,TAU);c.fill()}
function ell(c:C,x:number,y:number,rx:number,ry:number,col:string){fill(c,col);c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.fill()}
function line(c:C,pts:number[][],col:string,w:number){c.strokeStyle=col;c.lineWidth=w;c.lineCap='round';c.lineJoin='round';c.beginPath();pts.forEach(([x,y],i)=>i===0?c.moveTo(x,y):c.lineTo(x,y));c.stroke()}
function poly(c:C,pts:number[][],col:string){fill(c,col);c.beginPath();pts.forEach(([x,y],i)=>i===0?c.moveTo(x,y):c.lineTo(x,y));c.closePath();c.fill()}
function rrect(c:C,x:number,y:number,w:number,h:number,r:number,col:string){fill(c,col);c.beginPath();c.roundRect(x,y,w,h,r);c.fill()}
function strokeArc(c:C,x:number,y:number,r:number,a:number,b:number,col:string,w:number){c.strokeStyle=col;c.lineWidth=w;c.lineCap='round';c.beginPath();c.arc(x,y,r,a,b);c.stroke()}
function glow(c:C,x:number,y:number,p:number,rad=54){
 if(p<=.02)return;
 c.save();const g=c.createRadialGradient(x,y,1,x,y,rad);
 g.addColorStop(0,'rgba(255,217,117,'+(.38*p)+')');g.addColorStop(.35,'rgba(255,210,108,'+(.18*p)+')');g.addColorStop(1,'rgba(255,207,98,0)');
 fill(c,'rgba(0,0,0,0)');c.fillStyle=g;c.fillRect(x-rad,y-rad,rad*2,rad*2);c.restore();
}
function firefly(c:C,x:number,y:number,t:number,intensity=1,size=1){
 const pulse=.85+.15*sin(t*7),p=intensity*pulse;
 glow(c,x,y,p,65*size);
 const core=mix(3,8,intensity)*size;
 // Wing/body and a golden core; restrained ring is a deliberate MG graphic cue.
 c.save();c.translate(x,y);c.scale(size,size);c.rotate(-.15+.2*sin(t*2));
 const wing=4+3*Math.abs(sin(t*38));
 ell(c,-4,-4,wing,3.5,'rgba(206,240,220,.37)');ell(c,4,-4,wing,3.5,'rgba(206,240,220,.37)');
 circle(c,0,0,core/size,intensity>.32?pal.gold:'#b38f5f');circle(c,-1.8,-1.8,1.7,intensity>.32?'#fff6d5':'#d9b883');
 c.restore();
 if(intensity>.65){c.save();c.globalAlpha=.13*p;strokeArc(c,x,y,17*size,0,TAU,pal.gold,1.2);c.restore();}
}
function tinyStar(c:C,x:number,y:number,r:number,color:string){poly(c,[[x-r,y],[x,y-r],[x+r,y],[x,y+r]],color)}
function hill(c:C,color:string,points:number[][]){
 c.beginPath();c.moveTo(0,H);c.lineTo(0,points[0][1]);
 for(let i=1;i<points.length;i+=3)c.bezierCurveTo(...points[i] as [number,number],...points[i+1] as [number,number],...points[i+2] as [number,number]);
 c.lineTo(W,H);c.closePath();fill(c,color);c.fill()
}
function grass(c:C,x:number,y:number,s:number,color:string){
 c.save();c.translate(x,y);c.scale(s,s);line(c,[[0,0],[-3,-14],[-10,-24]],color,2.4);line(c,[[0,0],[3,-20],[12,-33]],color,2.4);line(c,[[1,-5],[9,-12],[16,-16]],color,2.4);c.restore()
}
function landscape(c:C,t:number,last=false){
 const g=c.createLinearGradient(0,0,0,720);g.addColorStop(0,'#122b3c');g.addColorStop(.65,'#254a55');g.addColorStop(1,'#2c5a61');c.fillStyle=g;c.fillRect(0,0,W,H);
 // Upper sky is quiet; moon and a few pinprick stars give spatial hierarchy.
 const mx=1032,my=151;
 circle(c,mx,my,65,'#b1c7bc');circle(c,mx+26,my-18,61,'#193747');
 for(const [x,y,r] of [[100,145,2],[172,63,3],[353,112,2],[527,55,1.6],[621,190,2],[830,80,2],[1161,80,2],[1194,214,1.5],[433,231,1.6],[930,244,1.5]])tinyStar(c,x,y,r,'#b9d0c6');
 // Hills use separate vector shapes; fine contour rows imply depth without texture overlays.
 hill(c,'#1f4350',[[0,350],[165,230],[320,250],[440,350],[610,390],[780,258],[900,301],[1080,350],[1160,243],[1280,330]]);
 hill(c,'#24535a',[[0,450],[192,390],[280,300],[490,422],[684,515],[803,338],[1000,382],[1140,418],[1240,375],[1280,359]]);
 hill(c,'#31656a',[[0,526],[160,445],[280,494],[475,472],[620,462],[825,480],[980,454],[1090,428],[1210,466],[1280,505]]);
 // S-curving path with tapered distance point, broad foreground.
 c.beginPath();c.moveTo(816,442);c.bezierCurveTo(791,496,510,529,400,720);c.lineTo(1020,720);c.bezierCurveTo(800,602,946,504,832,442);c.closePath();fill(c,'#608184');c.fill();
 c.beginPath();c.moveTo(826,448);c.bezierCurveTo(792,508,634,526,554,720);c.strokeStyle='#88a3a0';c.lineWidth=2;c.setLineDash([5,15]);c.stroke();c.setLineDash([]);
 for(let i=0;i<60;i++){
  const x=(113+i*193)%W,y=482+((i*73)%218);if(x>400&&x<1025&&y>570)continue;
  grass(c,x,y,.38+(y-482)/350, i%3===0?'#6d9690':'#244e57');
 }
 // Foreground blade silhouettes create close depth.
 for(let i=0;i<15;i++){const x=(i<8?i*42:1000+(i-8)*45);grass(c,x,710,1.15+((i*7)%5)*.13,'#193f4b')}
 if(last){
  // Soft golden illumination local to the low flight path, not global exposure.
  for(const [x,y,r] of [[768,494,31],[689,550,50],[606,626,67]]){c.save();c.globalAlpha=.35;glow(c,x,y,1,r);c.restore()}
 }
}
function jar(c:C,x:number,y:number,s:number,open:number,light:number,t:number,inside=false){
 c.save();c.translate(x,y);c.scale(s,s);
 // Glass jar: open top neck, transparent face, edges and specular streak.
 const body=(fn:'fill'|'stroke',style:string,w=3)=>{
  c.beginPath();c.moveTo(-33,-51);c.lineTo(-33,-37);c.quadraticCurveTo(-45,-28,-45,-14);
  c.lineTo(-45,49);c.quadraticCurveTo(-45,60,-31,61);c.lineTo(31,61);c.quadraticCurveTo(45,60,45,49);
  c.lineTo(45,-14);c.quadraticCurveTo(45,-28,33,-37);c.lineTo(33,-51);
  if(fn==='stroke'){c.strokeStyle=style;c.lineWidth=w;c.lineCap='round';c.stroke()}else{c.closePath();fill(c,style);c.fill()}
 };
 body('fill','rgba(148,212,211,.13)');if(inside)firefly(c,7+6*sin(t*4),9+7*cos(t*3),t,light,.75);
 body('stroke','#a6cbc7',2.8);
 strokeArc(c,0,55,25,.19,Math.PI-.19,'rgba(220,239,218,.40)',1.8);
 line(c,[[-33,-29],[-35,-11],[-35,28]],'rgba(220,239,218,.66)',3.4);
 line(c,[[27,19],[27,40]],'rgba(220,239,218,.34)',2.1);
 ell(c,0,-51,34,7,'rgba(20,52,63,.65)');c.strokeStyle='#b6d2c9';c.lineWidth=2.6;c.beginPath();c.ellipse(0,-51,34,7,0,0,TAU);c.stroke();
 c.save();c.translate(mix(0,5,open),mix(-57,-106,open));c.rotate(-open*.48);
 rrect(c,-38,-5,76,15,4,'#b7a578');line(c,[[-32,1],[33,1]],'#dbc48c',2.4);
 for(let i=-30;i<34;i+=9)line(c,[[i,3],[i,8]],'#8b805d',1.2);c.restore();c.restore();
}
function child(c:C,x:number,feet:number,s:number,t:number,walk:number,reach:number,look:number,smile:number,jarVisible:boolean,jarOpening=0){
 // Each silhouette part is an editable geometric layer with a common scale/feet root.
 c.save();c.translate(x,feet);c.scale(s,s);const step=sin(t*11)*walk;
 ell(c,0,5,55,8,'rgba(13,35,44,.45)');
 line(c,[[-14,-70],[-18-16*step,-39],[-17+22*step,0]],pal.pant,17);
 line(c,[[14,-70],[17+16*step,-34],[16-22*step,0]],'#495b65',17);
 rrect(c,-28+22*step,-9,32,13,5,pal.dark);rrect(c,4-22*step,-9,32,13,5,pal.dark);
 const bob=-Math.abs(step)*4;
 c.translate(0,bob);
 // Tailored jacket, scarf, mitts.
 line(c,[[-21,-127],[-31-4*step,-104],[-28-7*step,-83]],'#4d978f',18);circle(c,-28-7*step,-83,9,pal.skinlight);
 poly(c,[[-23,-134],[22,-134],[34,-71],[-30,-71]],pal.coat);line(c,[[0,-125],[0,-78]],'#4a938e',2);
 rrect(c,-21,-106,14,15,3,'#529e97');
 rrect(c,-24,-134,49,11,5,pal.red);poly(c,[[-19,-127],[-27-8*step,-97],[-9,-103],[-5,-127]],pal.red);
 const handX=mix(41,74,reach),handY=mix(-87,-137,reach);
 line(c,[[18,-125],[36+10*reach,-104-14*reach],[handX,handY]],'#85cab8',18);
 circle(c,handX,handY,10,pal.skinlight);
 // Head and face in a single silhouette, nose points toward firefly.
 c.save();c.translate(0,-166);c.rotate(-.05*look);
 circle(c,0,0,34,pal.skinlight);circle(c,-30,4,8,pal.skin);
 c.beginPath();c.arc(-2,-5,34,Math.PI*.92,Math.PI*2);c.lineTo(28,-8);c.quadraticCurveTo(8,-12,-3,-26);c.quadraticCurveTo(-16,-16,-29,3);c.closePath();fill(c,pal.hair);c.fill();
 poly(c,[[27,1],[37,9],[28,12]],pal.skinlight);
 circle(c,17,-1-look*3,2.8,pal.dark);
 strokeArc(c,17,10,9,.2,2.2,smile?'#7b544a':'#9d6958',2.0);
 ell(c,19,10,5.4,3.2,'#d5937e');
 c.restore();
 if(jarVisible)jar(c,-29-7*step,-66,.35,jarOpening,0,t,false);
 c.restore();
}
function tallChild(c:C,t:number,opening:boolean,jx:number,jy:number,scale:number,open:number,smile:number){
 // Close-up composition: child at left, hand holding bottom of jar; gaze anchored to glass.
 c.save();c.translate(320,424);c.scale(2.9,2.9);
 line(c,[[-30,45],[-53,100]],pal.pant,30);
 poly(c,[[-44,-17],[43,-17],[63,124],[-63,124]],pal.coat);
 line(c,[[0,5],[0,115]],'#4a938e',2);
 rrect(c,-40,-21,84,19,7,pal.red);poly(c,[[-30,-5],[-46,45],[-16,50],[-3,-5]],pal.red);
 // Supporting arm and second arm reaching the lid, with rounded stroke caps.
 line(c,[[36,17],[90,65],[(jx-320)/2.9-42,(jy-424)/2.9+50]],'#4d978f',24);
 // head offset
 c.save();c.translate(-7,-80);c.rotate(opening?.03:-.035);
 circle(c,0,0,57,pal.skinlight);circle(c,-51,6,13,pal.skin);
 c.beginPath();c.arc(-4,-8,57,Math.PI*.94,TAU);c.lineTo(50,-9);c.quadraticCurveTo(20,-23,-6,-43);c.quadraticCurveTo(-32,-27,-49,5);c.closePath();fill(c,pal.hair);c.fill();
 poly(c,[[50,0],[65,14],[50,21]],pal.skinlight);
 const blink=Math.pow(Math.max(0,cos(t*2.1+1)),34);
 ell(c,29,-2+(opening?-4:0),4.7,mix(6,1,blink),pal.dark);
 line(c,[[21,-14],[34,-17]],'#736051',2.4);
 ell(c,31,17,9,5,'#d5937e');
 if(smile>.4)strokeArc(c,31,17,13,.17,2.2,'#86584c',2.8);
 else line(c,[[28,30],[43,27]],'#86584c',2.5);
 c.restore();
 c.restore();
 // Supporting hand at bottom, then jar separately; handle is in foreground.
}
function closeBackdrop(c:C,t:number,sad:number){
 c.fillStyle='#1d3d49';c.fillRect(0,0,W,H);
 c.fillStyle='#315c61';c.beginPath();c.ellipse(945,295,375,290,0,0,TAU);c.fill();
 c.strokeStyle='#3e6a6b';c.lineWidth=1.2;
 for(const r of [304,326,350]){c.beginPath();c.arc(920,312,r,-1.25,2.4);c.stroke()}
 c.fillStyle='#264b53';c.beginPath();c.moveTo(0,590);c.quadraticCurveTo(640,527,1280,578);c.lineTo(1280,720);c.lineTo(0,720);c.closePath();c.fill();
 for(const [x,y] of [[85,96],[1203,86],[1058,576],[710,95]])tinyStar(c,x,y,3,'#68958c');
 // dotted motion arcs help the viewer read the flight.
 c.strokeStyle='rgba(187,211,188,.26)';c.setLineDash([3,13]);c.lineWidth=2;
 c.beginPath();c.moveTo(1050,116);c.quadraticCurveTo(959,55,893,154);c.quadraticCurveTo(861,206,848,259);c.stroke();c.setLineDash([]);
}
function scene1(c:C,t:number){
 landscape(c,t);
 const p=ease(t,.65,3.25),cx=mix(264,536,p);
 const fx=mix(780,654,ease(t,.3,3.2))+12*sin(t*4),fy=mix(308,395,ease(t,.5,3.1))+9*cos(t*3);
 child(c,cx,586,1.28,t,1-ease(t,2.7,3.35),ease(t,2,3.35),1,1,true);
 firefly(c,fx,fy,t,1,1.15);
 for(let i=1;i<=5;i++){const a=i/5;circle(c,fx+18+i*8,fy-11+i*8,2*(1-a)+.6,'rgba(255,221,126,'+(.23*(1-a))+')')}
 // single brief circle on noticing, small and not continuously flashing.
 const ping=ease(t,.65,1.3);if(t<1.4&&t>.6){c.save();c.globalAlpha=.26*(1-ping);strokeArc(c,fx,fy,20+50*ping,0,TAU,pal.gold,2);c.restore()}
}
function scene2(c:C,t:number,state:StoryState){
 const q=t-3.5;
 closeBackdrop(c,q,0);
 const jx=860,jy=434,s=2.72;
 const capture=Number(state["capture-progress"]),lid=Number(state["lid-opening"]),dim=Number(state["fly-brightness"]);
 tallChild(c,q,false,jx,jy,s,lid,0);
 jar(c,jx,jy,s,lid,dim,q,state["fly-container"]==="jar");
 // Second hand carries lid, always anchored to its actual position.
 const lidX=jx+5*s*lid,lidY=jy+(-57-49*lid)*s;
 line(c,[[469,366],[563,243],[lidX-98,lidY]],'#85cab8',57);
 ell(c,lidX-93,lidY,32,24,pal.skinlight);
 // Supporting fingers overlap only glass side, leaving the insect readable.
 ell(c,jx-121,jy+144,33,24,pal.skinlight);
 if(state["fly-container"]!=="jar"){
  const x=mix(1050,jx+7*s,capture)+14*sin(q*5)*(1-capture);
  const y=mix(154,jy+9*s,capture)-40*sin(capture*Math.PI);
  firefly(c,x,y,q,1,1.65);
 }
}
function scene3(c:C,t:number,state:StoryState){
 const q=t-7, jx=860,jy=434,s=2.72;
 closeBackdrop(c,q,0);
 const open=Number(state["lid-opening"]),escape=Number(state["escape-progress"]),bright=Number(state["fly-brightness"]);
 tallChild(c,q,true,jx,jy,s,open,ease(q,1.6,2.8));
 jar(c,jx,jy,s,open,bright,q,state["fly-container"]==="jar");
 const lidX=jx+5*s*open,lidY=jy+(-57-49*open)*s;
 line(c,[[469,366],[563,243],[lidX-98,lidY]],'#85cab8',57);
 ell(c,lidX-93,lidY,32,24,pal.skinlight);ell(c,jx-121,jy+144,33,24,pal.skinlight);
 if(state["fly-container"]!=="jar"){
  // Travels through the jar's open mouth before curving away.
  const u=escape;
  const fx=u<.46?mix(jx+7*s,jx,u/.46):mix(jx,1088,(u-.46)/.54);
  const fy=u<.46?mix(jy+9*s,jy-170,u/.46):mix(jy-170,120,(u-.46)/.54);
  firefly(c,fx,fy,q,bright,1.65);
  for(let i=1;i<5;i++){circle(c,fx-10*i,fy+11*i,2.2-i*.3,'rgba(255,221,126,'+(.3-i*.05)+')')}
 }
}
function scene4(c:C,t:number,state:StoryState){
 const q=t-10.5;
 landscape(c,t,true);
 const p=ease(q,0,4.3);const x=mix(440,812,p),foot=mix(625,492,p),s=mix(1.43,.78,p);
 child(c,x,foot,s,t,1-.42*ease(q,3.9,4.5),.12,.3,1,true,Number(state["lid-opening"]));
 const positions=[[705,425],[800,362],[923,406],[1016,345],[777,487],[624,531]];
 for(let i=0;i<positions.length;i++){
  const [px,py]=positions[i]!;
  const reveal=i===0?1:Number(state["swarm-presence"])*ease(q,.25+i*.30,1+i*.34);
  const a=sin(t*2.1+i*1.4),b=cos(t*1.7+i*.9);
  const fx=px+a*17,fy=py+b*10;
  if(reveal>0) {
   c.save();c.globalAlpha=reveal;
   firefly(c,fx,fy,t+i*.7,.72+.22*sin(i+t*3),.86+(i%2)*.12);
   c.restore();
  }
 }
 // At the close, a quiet caption reinforces the action only after it reads.
 const a=ease(q,3.25,4.45);if(a>0){
  c.save();c.globalAlpha=a*.86;fill(c,'#d7ddc4');c.font='500 32px "Noto Sans CJK SC", sans-serif';c.textAlign='left';c.fillText('把光还给夜晚',76,108);c.restore();
 }
}
export default function make(){
 return film({frames:routeClock.shared.totalFrames,fps:eventTrack.fps,bpm:60,samples:1,shutterSeconds:0,scale:2/3},undefined,{
 cuts:routeClock.shared.track.shots.slice(1).map(s=>s.start),draw(c,m){c.scale(1.5,1.5);c.translate(-640,-360);
 const frame=Math.min(routeClock.shared.totalFrames-1e-6,Math.max(0,m.seconds*eventTrack.fps)),sample=routeClock.shared.at(frame), t=routeClock.localFrame(frame)/eventTrack.fps;
 if(sample.shot==="find")scene1(c,t);else if(sample.shot==="catch")scene2(c,t,sample.state);else if(sample.shot==="release")scene3(c,t,sample.state);else scene4(c,t,sample.state);
 }});
}
