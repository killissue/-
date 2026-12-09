((scope)=>{
 const find=(nodes,id)=>{
  for(const n of nodes){if(n.id===id)return n;if(n.layers){const hit=find(n.layers,id);if(hit)return hit;}}
 };
 // samples: [frame, mouth width, opening]. Sparse, increasing frame numbers.
 function animateMouth(scene,who,samples){
  const head=find(scene.layers,who+'-head');
  if(!head)throw Error('场景中没有对应主播：'+who);
  const i=head.layers.findIndex(l=>l.id===who+'-mouth');
  const [x,y]=head.layers[i].pivot;
  const timed=fn=>samples.map(([f,w,o])=>[f/scene.fps,fn(w,o)]);
  const v=(suffix,d,color,tracks)=>({id:who+'-speech-'+suffix,type:'shape',d,color,grain:.05,...(tracks?{tracks}:{})});
  head.layers.splice(i-1,2,
   v('rest',`M${x-17} ${y-2}Q${x} ${y+2} ${x+17} ${y-5}Q${x+2} ${y+11} ${x-17} ${y-2}Z`,'#884d50',{opacity:timed((_,o)=>1-Math.min(1,o*5))}),
   {id:who+'-speech-open',type:'group',pivot:[x,y],tracks:{opacity:timed((_,o)=>Math.min(1,o*5)),sx:timed(w=>w),sy:timed((_,o)=>.15+.85*o)},layers:[
    v('inside',`M${x-23} ${y-1}Q${x} ${y-9} ${x+22} ${y-3}Q${x+17} ${y+16} ${x} ${y+17}Q${x-17} ${y+17} ${x-23} ${y-1}Z`,'#713e46'),
    v('teeth',`M${x-15} ${y-1}Q${x} ${y-5} ${x+15} ${y-3}Q${x+11} ${y+2} ${x} ${y+3}Q${x-11} ${y+3} ${x-15} ${y-1}Z`,'#f2d5bb'),
    v('lower',`M${x-9} ${y+12}Q${x+1} ${y+5} ${x+10} ${y+12}Q${x} ${y+17} ${x-9} ${y+12}Z`,'#b16864')
   ]});
 }
 function dialogue(){
  const scene=structuredClone(scope.HardlightCast.sceneFor('both'));scene.frames=450;
  find(scene.layers,'camera').transform={x:-2,y:42,sx:1.14,sy:1.14};
  for(const who of ['a','b']){
   const A=who==='a', samples=new Map([[0,[1,0]],[449,[1,0]]]);
   for(const [person,start,line] of scope.HardlightDialogueCues){
    if(person!==who)continue;
    samples.set(start-1,[1,0]);samples.set(start+line.length,[1,0]);
    for(const [j,[shape,open]] of line.entries())samples.set(start+j,[open>6?({O:.58,R:1.18,M:.86}[shape]):1,open/100]);
   }
   animateMouth(scene,who,[...samples].sort((a,b)=>a[0]-b[0]).map(([f,x])=>[f,...x]));
   const brows=find(scene.layers,who+'-brows');brows.pivot=[0,155];
   brows.tracks=A?{y:[[0,0],[.48,-8],[1.7,-11],[2.65,-8],[3.4,0],[6.7,-9],[8.8,-5],[9.65,0],[15,0]],rotation:[[0,0],[.6,-5],[2.2,-7],[3.5,0],[6.7,-3],[9.7,0]]}:{y:[[0,0],[1.7,-2],[2.2,-5],[3.3,1],[4.45,-4],[5.75,0],[7.5,-3],[9.3,0],[10.8,-3],[12.25,0],[15,0]]};
   const eyes=find(scene.layers,who+'-eyes');
   eyes.tracks.sy=A?[[0,1],[.56,1.14],[2,1.18],[2.72,1.03],[3.94,1],[4.03,.07],[4.13,1],[6.8,1.13],[8.7,1],[9.31,.93],[9.4,.08],[9.52,.87],[15,.93]]:[[0,.86],[2.1,1.01],[2.72,.87],[3.05,.08],[3.17,.84],[5.7,.9],[7.54,.96],[8.85,.9],[9.6,.08],[9.72,.86],[11.7,.92],[13.2,.80],[15,.87]];
   const gaze=A?[[0,0],[.6,-4],[1.8,-5],[2.57,5],[5.7,5],[6.57,-5],[9.1,-5],[10.1,3],[13,1]]:[[0,0],[.98,-5],[3.25,-5],[3.7,0],[5.6,-6],[8.7,-6],[9.6,-2],[11,0],[13,0]];
   for(const id of A?['a-iris','a-pupils','a-eye-pin']:['b-irises','b-eye-lights'])find(scene.layers,id).tracks={x:gaze};
   find(scene.layers,who+'-head').tracks=A?{rotation:[[0,-3],[.7,-6],[2.4,-5],[3.2,1],[5.7,1],[7.3,-6],[9.1,-2],[10.15,1],[13,-3]]}:{rotation:[[0,4],[2.05,1],[3.4,-2],[3.84,1],[4.1,-2],[5.7,0],[7.55,-3],[8.1,0],[9.8,2],[10.9,-2],[11.25,1],[11.5,-2],[13,3]],y:[[0,0],[3.4,0],[3.85,3],[4.1,0],[10.5,0],[11.1,3],[11.4,0],[13,0]]};
  }
  return scene;
 }
 scope.HardlightPerformance={dialogue,animateMouth,find};
})(globalThis);
