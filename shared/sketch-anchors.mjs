/** Frame-local anchors from the very same sketch sampler used by both renderers. */
export function sketchAnchors(frame){
  return frame.shapes.flatMap(s=>{
    const position=[(s.x+s.w/2)/100,(s.y+s.h/2)/100];
    if(!(s.opacity>0)||!position.every(v=>v>=0&&v<=1))return [];
    return [{id:"shape:"+s.id,kind:s.kind==="figure"?"actor":"object",position,
      state:s.kind==="figure"&&s.pose?s.pose:s.kind}];
  });
}
