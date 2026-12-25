/** Descriptive observations only. No score, workflow state or acceptance criteria. */
export type SceneNote = { title?: string; motion?: string; material?: string; camera?: string; sound?: string; why?: string };
export function notesFrom(json:string):SceneNote[] {
  try {
    const rows=JSON.parse(json)?.scenes;
    return Array.isArray(rows) ? rows.map(row=>Object.fromEntries(
      Object.entries(row??{}).filter(([,v])=>typeof v==="string"))) : [];
  } catch { return []; }
}

export function echoes(rows: SceneNote[]) {
  const groups=new Map<string,number[]>();
  rows.forEach((row,index)=>{
    for(const field of ["material","camera","motion"] as const) {
      const value=row[field]?.trim().replace(/\s+/g," ");
      if(!value) continue;
      const key=({material:"素材",camera:"机位",motion:"动作"})[field]+" · "+value;
      const list=groups.get(key)??[];
      list.push(index);
      groups.set(key,list);
    }
  });
  return [...groups].filter(([,ids])=>ids.length>1);
}

// Compare central image edges, ignoring fixed headers, subtitles and large blank areas.
export function signature(rgba:Uint8ClampedArray,width:number,height:number){
  const v:number[]=[];
  let norm=0;
  for(let y=Math.floor(height*.16); y<height*.81; y++) {
    for(let x=1;x<width;x++) {
      const p=4*(y*width+x);
      for(const delta of [4,4*width]){
        let diff=0;
        for(let k=0;k<3;k++) diff+=Math.abs(rgba[p+k]!-rgba[p+k-delta]!);
        const w=Math.max(0,diff/3-9);
        v.push(w);
        norm+=w*w;
      }
    }
  }
  return norm>10000 ? Float32Array.from(v,x=>x/Math.sqrt(norm)) : null;
}

export type Sample={ time:number; thumb:string; vector:Float32Array|null };
export function matches(samples:Sample[]){
  const pairs:{left:Sample;right:Sample;similarity:number}[]=[];
  samples.forEach((right,j)=>{
    const b=right.vector;
    if(!b) return;
    let best=.72;
    let left:Sample|undefined;
    for(let i=0;i<j-1;i++){
      const candidate=samples[i]!;
      const a=candidate.vector;
      if(!a || a.length!==b.length) continue;
      let dot=0;
      for(let k=0;k<a.length;k++) dot+=a[k]!*b[k]!;
      if(dot>best){best=dot;left=candidate;}
    }
    if(left) pairs.push({left,right,similarity:best});
  });
  return pairs.sort((a,b)=>b.similarity-a.similarity);
}
