import type { LiveScene } from "../../../../shared/live-preview";

// A reproducible tear study. The random-looking irregularities only depend on the
// strand index, so changing thread count leaves all existing strands in place.
const noise=(i:number)=>{const n=Math.sin(37.71*i+8.1)*46553;return n-Math.floor(n);};
const edge=(y:number)=>400+22*Math.sin(y/64)+7*Math.cos(y/13)+4*Math.sin(y/3);
const travel=(t:number)=>Math.min(1,Math.max(0,(t-40)/48));
const gap=(t:number)=>4+178*(1-Math.cos(Math.PI*travel(t)))/2;
const row=(i:number)=>32+456*noise(i+1);
type Thread={x:number;v:number;broken:boolean};
const context=(w:number,h:number)=>{
  const canvas=document.createElement("canvas");
  canvas.width=w;canvas.height=h;
  return canvas.getContext("2d")!;
};

function fabric(side:number) {
  const c=context(800,520);
  const shade=c.createLinearGradient(0,0,800,260);
  shade.addColorStop(0,"#4e9a92");shade.addColorStop(.48,"#185553");shade.addColorStop(1,"#39736d");
  c.fillStyle=shade;c.fillRect(0,0,800,520);
  for(let i=0;i<800;i+=2) {
    c.fillStyle=i%4?"#022d3566":"#c4f1ca30";c.fillRect(i,0,1,520);
    c.fillStyle=i%6?"#89cac33b":"#05383790";c.fillRect(0,i,800,1);
  }
  for(let i=0;i<8500;i++) {
    c.fillStyle=i%2?"#00141936":"#e2fce420";
    c.fillRect(noise(i+2)*800,noise(i+320)*520,2+noise(i)*8,1);
  }
  for(let y=0;y<520;y+=2) {
    const x=edge(y)+side*(noise(y)*8-2);
    const g=c.createLinearGradient(x,y,x+side*70,y);
    g.addColorStop(0,"#071b21c9");g.addColorStop(.14,"#85c8af60");g.addColorStop(1,"#022b2b00");
    c.fillStyle=g;c.fillRect(x,y,side*70,2);
    c.clearRect(x,y,-side*800,2);
    c.fillStyle=y%4?"#9bbda8":"#638e85";c.fillRect(x,y,-side*(noise(400+y)*16+2),1);
  }
  return c.canvas;
}

export default function create():LiveScene<Thread[]> {
  const left=fabric(-1),right=fabric(1);
  return {
    title:"棉线拉伸与断裂",width:800,height:520,fps:24,frames:144,focus:74,
    controls:[
      {key:"fibers",label:"纤维束数",min:8,max:96,step:1,initial:44},
      {key:"threshold",label:"断裂伸长",min:40,max:180,step:2,initial:124,from:40},
      {key:"spring",label:"回缩力度",min:.02,max:.4,step:.01,initial:.15,from:40},
      {key:"drag",label:"阻尼",min:.04,max:.6,step:.01,initial:.21,from:40}
    ],
    initial:p=>Array.from({length:p.fibers!},()=>({x:0,v:0,broken:false})),
    step(threads,t,p) {
      const length=gap(t);
      threads.forEach((r,i)=>{
        if(!r.broken) {
          r.x=length;
          if(t>=40&&length>p.threshold!*(.55+.65*noise(60+i))) r.broken=true;
        } else {
          const rest=15+noise(3*i)*25;
          r.v=(r.v+(rest-r.x)*p.spring!)*(1-p.drag!);
          r.x+=r.v;
        }
      });
    },
    draw(c,t,_p,threads) {
      const d=gap(t);
      const backdrop=c.createLinearGradient(0,0,0,520);
      backdrop.addColorStop(0,"#100f15");backdrop.addColorStop(.55,"#392d2a");backdrop.addColorStop(1,"#171317");
      c.fillStyle=backdrop;c.fillRect(0,0,800,520);
      c.drawImage(left,-d,0); c.drawImage(right,d,0);
      c.lineCap="round";
      threads.forEach(({x,v,broken},i)=>{
        const y=row(i),a=edge(y),sag=(1-travel(t))*22*noise(i*3);
        for(let j=0;j<6;j++) {
          const k=i*11+j,h=(noise(k)-.5)*10,bow=(noise(k+45)-.5)*16;
          for(const side of [-1,1]) {
            const start=a+side*(d+7),end=broken?start-side*(x+noise(k)*12):a;
            const offset=broken?v*1.6+bow*2:sag;
            c.beginPath();c.moveTo(start,y+h);
            c.bezierCurveTo(start-side*20,y+h+bow,(start+end)/2,y+h+offset+bow,end,y+h+offset);
            c.lineWidth=j? .55+noise(k):2;
            c.strokeStyle=j===0?"#130d0a88":j===1?"#d3ab76dc":j===2?"#ffedc1ad":"#fff9dc70";
            c.stroke();
          }
        }
      });
    }
  };
}
