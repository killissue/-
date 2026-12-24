import { checkedValues, defaults, type LiveScene, type Values } from "../../../shared/live-preview";

// One sampler per side. State and pixels are never shared between versions.
export class Sampler<S> {
  private cursor=0;
  private state:S;
  private values:Readonly<Values>;
  private snapshots=new Map<number,S>();
  private pixels=new Map<number,HTMLCanvasElement>();
  private readonly limit:number;
  readonly width:number;
  readonly height:number;
  readonly stats={steps:0,draws:0,hits:0,restores:0};

  constructor(private scene:LiveScene<S>, maxSide=640, private boundedIntervals=false) {
    this.values=defaults(scene);
    this.state=scene.initial(this.values);
    // Fit a complete three-second loop per side. A cache one frame too small
    // would evict the next frame on every step through a repeating interval.
    const capacity=Math.min(3*scene.fps,scene.frames);
    const budget=48*1024*1024/4;
    const scale=Math.min(1,maxSide/Math.max(scene.width,scene.height),
      Math.sqrt(budget/(capacity*scene.width*scene.height)));
    this.width=Math.max(1,Math.floor(scene.width*scale));
    this.height=Math.max(1,Math.floor(scene.height*scale));
    this.limit=Math.max(1,Math.min(capacity,Math.floor(budget/(this.width*this.height))));
  }

  update(next:Values) {
    const values=checkedValues(this.scene,next);
    const changed=this.scene.controls.filter(c=>this.values[c.key]!==values[c.key]);
    if(!changed.length)return;
    const first=Math.min(...changed.map(c=>c.from??0));
    this.values=values;
    // Only opt-in, stateless adapters may have a finite influence interval.
    // For simulation the state can propagate beyond any visual event end.
    const affected=(frame:number)=>this.boundedIntervals&&!this.scene.step
      ?changed.some(c=>frame>=(c.from??0)&&frame<(c.until??this.scene.frames)):frame>=first;
    for(const frame of this.pixels.keys()) if(affected(frame)) this.drop(frame);
    for(const t of this.snapshots.keys()) if(t>first) this.snapshots.delete(t);
    if(!this.scene.step){this.state=this.scene.initial(this.values);return;}
    if(!first||this.cursor>first) this.rewind(first);
  }

  private rewind(to:number) {
    this.cursor=Math.max(0,...Array.from(this.snapshots.keys()).filter(t=>t<=to));
    if(this.cursor) {
      this.state=structuredClone(this.snapshots.get(this.cursor)!);
      this.stats.restores++;
    } else this.state=this.scene.initial(this.values);
  }

  private drop(frame:number) {
    const canvas=this.pixels.get(frame)!;
    canvas.width=0;
    this.pixels.delete(frame);
  }

  at(frame:number) {
    if(!Number.isInteger(frame)||frame<0||frame>=this.scene.frames) throw new Error("帧号超出场景");
    const hit=this.pixels.get(frame);
    if(hit) {
      this.pixels.delete(frame); this.pixels.set(frame,hit); this.stats.hits++;
      return hit;
    }
    const {step,width,height}=this.scene;
    if(step) {
      if(this.cursor>frame+1) this.rewind(frame+1);
      while(this.cursor<=frame) {
        step(this.state,this.cursor,this.values);
        this.cursor++;this.stats.steps++;
        if(this.cursor%12===0) {
          this.snapshots.set(this.cursor,structuredClone(this.state));
          if(this.snapshots.size>32) this.snapshots.delete(this.snapshots.keys().next().value!);
        }
      }
    }
    const canvas=document.createElement("canvas");
    canvas.width=this.width;canvas.height=this.height;
    const ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("无法创建试演画布");
    ctx.scale(this.width/width,this.height/height);
    this.scene.draw(ctx,frame,this.values,this.state);
    this.stats.draws++;
    if(this.pixels.size>=this.limit) this.drop(this.pixels.keys().next().value!);
    this.pixels.set(frame,canvas);
    return canvas;
  }

  // Bypass the pixel cache for a repeat-frame identity check. The existing
  // state/snapshot path must actually revisit the requested frame.
  redrawAt(frame:number){
    if(this.pixels.has(frame))this.drop(frame);
    return this.at(frame);
  }

  dispose() {
    for(const frame of this.pixels.keys()) this.drop(frame);
    this.snapshots.clear();
    this.scene.dispose?.();
  }
}
