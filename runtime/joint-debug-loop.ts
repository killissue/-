import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser } from "playwright";
import { jointDecision, jointLoopCommand, jointLoopId, jointLoopSpec, type JointLoopReport, type JointMetrics, type JointStop } from "../shared/joint-debug-loop";

type State={mode:string;token:string;active:boolean};
type Dependencies={root:string;data:string;state:(id:number)=>Promise<State>};
type Active={runId:number;id:string;controller:AbortController;finished:Promise<void>};
const stableHash=(data:string)=>createHash("sha256").update(data).digest("hex");

export class JointDebugLoop {
  private active?:Active;
  constructor(private deps:Dependencies) {}
  private root(runId:number) {return join(this.deps.data,"debug-joint-loop",String(runId));}
  private folder(runId:number,id:string) {return join(this.root(runId),id);}
  async report(runId:number,id:string):Promise<JointLoopReport|null> {
    if(!jointLoopId.safeParse(id).success) return null;
    try {
      const info=JSON.parse(await readFile(join(this.folder(runId,id),"report.json"),"utf8")) as JointLoopReport;
      if(info.state==="running" && this.active?.id!==id)
        return {...info,state:"finished",stop:"unverified",error:"上次运行中断；已完成的取帧仍可查看。"};
      return info;
    } catch(error) {
      if((error as NodeJS.ErrnoException).code==="ENOENT")return null;
      throw error;
    }
  }
  async latest(runId:number) {
    // Polling the current run reads only the pointer and its single report.
    const current=await readFile(join(this.root(runId),"latest.txt"),"utf8").catch(()=>null);
    if(current&&jointLoopId.safeParse(current).success) {
      const found=await this.report(runId,current);
      if(found)return found;
    }
    return (await this.history(runId))[0]??null;
  }
  async history(runId:number) {
    const names=await readdir(this.root(runId)).catch(error=>{
      if((error as NodeJS.ErrnoException).code==="ENOENT") return [] as string[];
      throw error;
    });
    const ids=names.filter(name=>jointLoopId.safeParse(name).success);
    const reports=await Promise.all(ids.map(id=>this.report(runId,id)));
    return reports.filter(report=>report!==null).sort((a,b)=>b.startedAt.localeCompare(a.startedAt));
  }
  async image(runId:number,id:string,name:string) {
    if(!jointLoopId.safeParse(id).success||!/^round-[0-3]\.png$/.test(name)) return null;
    const report=await this.report(runId,id);
    if(!report?.rounds.some(r=>r.image===name)) return null;
    const path=join(this.folder(runId,id),name);
    return readFile(path).catch(error=>{
      if((error as NodeJS.ErrnoException).code==="ENOENT")return null;
      throw error;
    });
  }
  async command(input:unknown) {
    const args=jointLoopCommand.parse(input);
    if(args.action==="stop") {
      const job=this.active;
      if(job?.id!==args.id||job.runId!==args.run_id)throw new Error("这轮调试已不在运行。");
      job.controller.abort("stopped");
      return {id:job.id};
    }
    if(this.active)throw new Error("已有调试循环运行中；请等待它结束。");
    // Lock before awaiting project state: two concurrent requests must not start two browsers.
    const id=randomUUID(), runId=args.run_id, controller=new AbortController();
    const job:Active={id,runId,controller,finished:Promise.resolve()};
    this.active=job;
    let initial:State, fixture:string, code:string;
    try {
      initial=await this.deps.state(runId);
      if(initial.mode!=="debug"||!initial.active)throw new Error("只有未结束的调试执行单才能运行。");
      if(controller.signal.aborted)throw new Error("启动前已停止。");
      fixture=await readFile(join(this.deps.root,"tests/fixtures/public-sign-aftershock.json"),"utf8");
      code=await readFile(join(this.deps.root,"library/guides/design-assets/public-sign-figure/motion/joints.mjs"),"utf8");
      await mkdir(this.folder(runId,id),{recursive:true});
    } catch(error) {this.active=undefined;throw error;}
    const report:JointLoopReport={id,runId,startedAt:new Date().toISOString(),state:"running",
      fixture:args.baseline,sourceHash:stableHash(code+"\0"+fixture+"\0"+JSON.stringify(jointLoopSpec)),rounds:[],bestRound:null};
    try {
      await this.save(report);
      await writeFile(join(this.root(runId),"latest.next"),id);
      await rename(join(this.root(runId),"latest.next"),join(this.root(runId),"latest.txt"));
    } catch(error) {this.active=undefined;throw error;}
    job.finished=this.execute(job,report,initial,fixture,code).finally(()=>{if(this.active===job)this.active=undefined;});
    // The report is the only side effect. Failures are surfaced there; never publish a batch.
    void job.finished.catch(error=>console.error("调试循环回执写入失败",error));
    return {id};
  }
  private async save(report:JointLoopReport) {
    const folder=this.folder(report.runId,report.id);
    await writeFile(join(folder,"report.next"),JSON.stringify(report,null,2)+"\n");
    await rename(join(folder,"report.next"),join(folder,"report.json"));
  }
  private async execute(job:Active,report:JointLoopReport,initial:State,fixture:string,code:string) {
    let browser:Browser|undefined;
    const timer=setTimeout(()=>job.controller.abort("unverified"),30_000);
    const signal=job.controller.signal;
    const close=()=>void browser?.close().catch(()=>{});
    signal.addEventListener("abort",close,{once:true});
    const guard=async()=>{
      if(signal.aborted) throw Error("调试已停止");
      const now=await this.deps.state(job.runId);
      if(now.mode!=="debug"||!now.active||now.token!==initial.token) {
        job.controller.abort("mode-changed");throw Error("执行单或冻结基准有变化");
      }
      if(signal.aborted) throw Error("调试已停止");
    };
    try {
      await guard();
      const { chromium }=await import("playwright");
      const exe=process.env.DIRECTOR_DEBUG_BROWSER||process.env.CHROMIUM_PATH;
      browser=await chromium.launch({...(exe?{executablePath:exe}:process.platform==="win32"?{channel:"msedge"}:{}),
        timeout:8_000,headless:true});
      await guard();
      report.browser=browser.version();
      const page=await browser.newPage({viewport:{width:960,height:430}});
      await page.route("**/*",request=>request.abort());
      await page.setContent('<body style="margin:0;background:#15232c"><canvas width="960" height="430"></canvas></body>');
      await page.addScriptTag({content:code.replace(/^export /gm,"")});
      const data=JSON.parse(fixture);
      // The nominal reference is measured by the same browser and exact same poses.
      let width:number=report.fixture==="fault"?jointLoopSpec.fault:jointLoopSpec.nominal;
      let best:JointMetrics|null=null, noGain=0;
      for(let round=0;round<=jointLoopSpec.maxRounds;round++) {
        await guard();
        const started=performance.now();
        const metrics=await page.evaluate(({data,width,nominal})=>{
          type Point=[number,number];type Limb={shoulder:Point;elbow:Point;wrist:Point};
          const ops=globalThis as unknown as {drawJointChain:(ctx:CanvasRenderingContext2D,p:Limb,style:Record<string,unknown>)=>void;
            solveProjectedArm:(a:Point,b:Point,length:number,bend:number)=>Limb;
            armBendDuringTurn:(t:number,f:number)=>number};
          const make=()=>{const c=document.createElement("canvas");c.width=960;c.height=540;return c.getContext("2d",{willReadFrequently:true})!;};
          const reference=make(), candidate=make(), sheet=document.querySelector("canvas")!.getContext("2d")!;
          const render=(ctx:CanvasRenderingContext2D,p:Limb,v:number,color="#6fecba")=>{
            ctx.clearRect(0,0,960,540);ops.drawJointChain(ctx,p,{stroke:color,width:v*data.scale,rounding:2.25*data.scale});
          };
          const out={samples:0,missed:0,contactDrift:0,poseChanged:0,outsideReference:0};
          const cases=[data.guard,...data.turn.frames];
          sheet.fillStyle="#14252c";sheet.fillRect(0,0,960,430);
          sheet.fillStyle="#d8f5ed";sheet.font="600 23px sans-serif";sheet.fillText("PUBLIC SIGN / JOINT CONTOUR",25,40);
          sheet.font="16px monospace";sheet.fillText("stroke width = "+width,25,72);
          sheet.font="16px sans-serif";
          for(const [i,frame] of cases.entries()){
            const poses:Limb[]=[];
            for(const [j,arm] of frame.arms.entries()){
              const side=j?-1:1;
              const bend=i===0?side:ops.armBendDuringTurn((frame.t-data.turn.start)/(data.turn.end-data.turn.start),side);
              const pose=ops.solveProjectedArm(arm.shoulder,arm.target,data.length,bend);
              const before=JSON.stringify(pose);
              render(reference,pose,nominal);
              render(candidate,pose,width);
              if(JSON.stringify(pose)!==before)out.poseChanged++;
              if(i===0)out.contactDrift=Math.max(out.contactDrift,Math.hypot(pose.wrist[0]-data.guard.contact[0],pose.wrist[1]-data.guard.contact[1]));
              const points=[pose.shoulder,pose.elbow,pose.wrist];
              const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
              const x=Math.max(0,Math.floor(Math.min(...xs)-20)),y=Math.max(0,Math.floor(Math.min(...ys)-20));
              const w=Math.min(960-x,Math.ceil(Math.max(...xs)+20)-x),h=Math.min(540-y,Math.ceil(Math.max(...ys)+20)-y);
              const a=reference.getImageData(x,y,w,h).data,b=candidate.getImageData(x,y,w,h).data;
              for(let k=3;k<a.length;k+=4)if(b[k]!>230&&a[k]!<128)out.outsideReference++;
              for(const p of points)for(const r of [0,8,10,11])for(let k=0;k<(r?8:1);k++){
                const px=Math.round(p[0]+r*Math.cos(Math.PI*k/4))-x,py=Math.round(p[1]+r*Math.sin(Math.PI*k/4))-y;
                const index=(py*w+px)*4+3;
                if(a[index]!<=230)continue;
                out.samples++;if(b[index]!<=230)out.missed++;
              }
              poses.push(pose);
            }
            if(i===0||i===5||i===11){
              const col=i===0?0:i===5?1:2,left=16+col*314;
              sheet.fillStyle="#213941";sheet.fillRect(left,106,300,268);
              sheet.save();sheet.beginPath();sheet.rect(left+3,109,294,235);sheet.clip();
              sheet.translate(left+150,217);
              const all=poses.flatMap(p=>[p.shoulder,p.elbow,p.wrist]);
              const loX=Math.min(...all.map(p=>p[0])),loY=Math.min(...all.map(p=>p[1]));
              const hiX=Math.max(...all.map(p=>p[0])),hiY=Math.max(...all.map(p=>p[1]));
              const scale=Math.min(240/Math.max(1,hiX-loX),185/Math.max(1,hiY-loY));
              sheet.scale(scale,scale);sheet.translate(-(loX+hiX)/2,-(loY+hiY)/2);
              poses.forEach((p,j)=>ops.drawJointChain(sheet,p,{stroke:j?"#9dd7fb":"#6fecba",width:width*data.scale,rounding:2.25*data.scale}));
              sheet.restore();sheet.fillStyle="#d8f5ed";sheet.fillText(Number(frame.t).toFixed(2)+" s",left+16,359);
            }
          }
          sheet.fillStyle="#d8f5ed";sheet.fillText(`missed ${out.missed} / ${out.samples}   •   outside ${out.outsideReference}   •   contact drift ${out.contactDrift.toFixed(3)} px`,26,409);
          return out;
        },{data,width,nominal:jointLoopSpec.nominal});
        const image=`round-${round}.png`;
        await page.locator("canvas").screenshot({path:join(this.folder(job.runId,job.id),image),timeout:5_000});
        await guard();
        const decision=jointDecision(metrics,best);
        const kept=decision==="goal"||decision==="improved";
        if(kept){best=metrics;report.bestRound=round;noGain=0;}
        else noGain++;
        report.rounds.push({round,width,metrics,kept,elapsedMs:Math.round(performance.now()-started),image});
        report.stop=decision==="goal"||decision==="regressed"||decision==="unverified"?decision:
          noGain>=jointLoopSpec.noGainLimit?"no-gain":round===jointLoopSpec.maxRounds||width>=jointLoopSpec.nominal?"budget":undefined;
        await this.save(report);
        if(report.stop)break;
        width=Math.min(jointLoopSpec.nominal,width+jointLoopSpec.increment);
      }
    } catch(error) {
      report.stop=signal.aborted ? signal.reason as JointStop : "unverified";
      report.error=report.stop==="unverified"?"本机浏览器不可用、取帧失败或超出时限；未判为通过。":
        report.stop==="mode-changed"?"执行单或冻结基准发生变化。":undefined;
    } finally {
      clearTimeout(timer);signal.removeEventListener("abort",close);await browser?.close().catch(()=>{});
      report.state="finished";report.finishedAt=new Date().toISOString();await this.save(report);
    }
  }
  async close() {const job=this.active;job?.controller.abort("stopped");await job?.finished.catch(()=>{});}
}
