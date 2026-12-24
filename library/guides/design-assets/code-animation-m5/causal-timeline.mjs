// Optional directing aid. Does not set fixed beat count, duration, or style.
export function compileCausalTimeline({fps,duration,beats}){
 if(!Number.isInteger(fps)||fps<1||fps>120||!Number.isFinite(duration)||duration<=0)throw Error('invalid timebase');
 const frames=Math.round(duration*fps);
 if(Math.abs(frames-duration*fps)>1e-6||!Array.isArray(beats)||!beats.length)throw Error('non-integral or empty timeline');
 let cursor=0;const ids=new Set(),events=new Map(),findings=[];
 const shots=beats.map((b)=>{
  if(typeof b.id!=='string'||!b.id||ids.has(b.id)||!Number.isInteger(b.start)||!Number.isInteger(b.end)||b.start!==cursor||b.end<=b.start||b.end>frames)throw Error('invalid contiguous beat: '+b.id);
  ids.add(b.id);cursor=b.end;
  if(!b.question||!b.change||!b.visibleEvidence)findings.push({beat:b.id,kind:'missing-visible-intent'});
  for(const event of b.events??[]){
   if(!event.id||events.has(event.id)||!Number.isInteger(event.frame)||event.frame<b.start||event.frame>=b.end)throw Error('invalid event: '+event.id);
   if(event.after&&!events.has(event.after))findings.push({beat:b.id,event:event.id,kind:'cause-not-yet-visible'});
   else if(event.after&&events.get(event.after)>=event.frame)findings.push({beat:b.id,event:event.id,kind:'cause-order'});
   events.set(event.id,event.frame);
  }
  return {...b,seconds:(b.end-b.start)/fps};
 });
 if(cursor!==frames)throw Error('timeline has uncovered frames');
 return {fps,frames,duration,shots,findings,at(frame){if(!Number.isInteger(frame)||frame<0||frame>=frames)throw RangeError('frame outside film');return shots.find(b=>frame>=b.start&&frame<b.end);}};
}
