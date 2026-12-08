const play=document.querySelector('#play'),seek=document.querySelector('#seek'),stamp=document.querySelector('#stamp'),status=document.querySelector('#status');
try{
 await import('/film.js');
 let animation=0;
 const show=t=>{window.frame(t);seek.value=t;stamp.textContent=t.toFixed(2)+' s'};
 const stop=()=>{cancelAnimationFrame(animation);animation=0;play.textContent='播放'};
 seek.addEventListener('input',()=>{stop();show(Number(seek.value))});
 play.disabled=false;
 play.onclick=()=>{if(animation){stop();return} const t0=performance.now(),start=Number(seek.value)>=14.99?0:Number(seek.value);play.textContent='暂停';
  const tick=now=>{const t=Math.min(15,start+(now-t0)/1000);show(t);if(t<15)animation=requestAnimationFrame(tick);else stop()};animation=requestAnimationFrame(tick)};
 document.querySelector('#verify').onclick=()=>{stop();const r=window.validate();show(Number(seek.value));
   status.textContent= r.unreached||r.worstFoot>.002||r.worstHand>.002||r.maxPalmGap>.004?'动作未通过，查阅终端 verify 报告':'601 组姿态通过：双脚站稳、左手可达、雪花贴近掌面'};
 show(0);
}catch(e){status.textContent=String(e.message??e);}
