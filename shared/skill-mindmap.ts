import { instructions,styleLabels,type StyleProfile } from "./reverse-style";

function escape(text:string) {
  return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
    .replaceAll('"',"&quot;").replaceAll("'","&#39;");
}
function row(label:string,value?:string) {
  return value?.trim() ? "<p><b>"+label+"</b>"+escape(value)+"</p>" : "";
}
function leaf(label:string,body:string,number:string,open=false) {
  return '<details'+(open?" open":"")+'><summary><i>'+number+'</i><span>'+escape(label)+'</span></summary><div>'+body+"</div></details>";
}
function branch(title:string,leaves:string[],color:string) {
  if(!leaves.length) return "";
  return '<section style="--ink:'+color+'"><h2>'+title+'</h2><article>'+leaves.join("")+"</article></section>";
}
export function skillMapDocument(profile:StyleProfile,slug:string) {
  const guide=instructions[profile.kind];
  const groups=new Map<string,string[]>();
  profile.rules.forEach((rule,index)=>{
    const leaves=groups.get(rule.group) ?? [];
    const times=rule.times.map(([a,b])=>a+"–"+b+" 秒").join("、");
    const body=row("何时用",rule.when)+row("怎么做",rule.apply)+row("避免",rule.avoid)+
      row("检查",rule.check)+row("原片依据",times);
    leaves.push(leaf(rule.title,body,String(index+1).padStart(2,"0")));
    groups.set(rule.group,leaves);
  });
  const usage=branch("如何使用",[
    leaf("调用示例",row("安装后","$"+slug+" "+guide.example),"↗"),
    leaf("输入",row("准备",guide.inputs),"＋"),
    leaf("输出",row("交付",guide.steps[3][1]),"→"),
  ],"#396457");
  const palette=["#955324","#34638b","#784f88","#287464","#5e6857"];
  const workflow=branch("AI 执行步骤",guide.steps.map(([name,body],i)=>leaf(name,row("步骤 "+(i+1),body),String(i+1))),"#3e5b70");
  const html=usage+Array.from(groups,([label,leaves],i)=>branch(escape(label),leaves,palette[i%palette.length]!)).join("")+workflow;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Skill 思维导图 · ${escape(slug)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f5f5ee radial-gradient(#d8dcd3 .8px,transparent 1px) 0 0/17px 17px;color:#213830;font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
main{max-width:1440px;margin:auto;padding:20px;--wire:#a0b7ad;--gap:clamp(14px,2vw,34px)}
header{display:flex;align-items:baseline;justify-content:space-between;gap:4px 14px;flex-wrap:wrap;padding:0 0 12px}
header span,footer{color:#51665d;font-size:12px}
h1,h2,p{margin:0}h1{font-size:17px}
.tree{display:grid;grid-template-columns:clamp(162px,18vw,232px) minmax(0,1fr);align-items:center}
.root{position:relative;display:grid;gap:8px;padding:18px 12px;text-align:center;border-radius:14px;background:#28594d;color:#fff;box-shadow:0 4px 10px #1f443221}
.root small{color:#e0f0e7;font-size:12px}.root strong{font-size:18px}.root code{font-size:12px;user-select:all}
.root:after,h2:after,article:before,section:before,section:after{content:"";position:absolute}
.root:after,h2:after,article:before{top:50%;left:100%;width:var(--gap);border-top:2px solid var(--wire)}
section{display:grid;grid-template-columns:116px minmax(0,1fr);gap:var(--gap);align-items:center;position:relative;padding:9px 0 9px var(--gap);margin-left:var(--gap)}
section:before,section:after{left:0;width:var(--gap);height:50%;border-left:2px solid var(--wire)}
section:before{top:0;border-bottom:1px solid var(--wire)}
section:after{bottom:0;border-top:1px solid var(--wire)}
section:first-child:before,section:last-child:after{display:none}
section:first-child:after{border-top-left-radius:14px}
section:last-child:before{border-bottom-left-radius:14px}
h2{position:relative;font-size:14px;text-align:center;padding:9px 6px;border-radius:10px;background:var(--ink);color:white}
h2:after{border-color:var(--ink)}
article{position:relative;display:flex;flex-wrap:wrap;gap:6px;padding:6px 0 6px 12px}
article:before{top:0;left:0;height:100%;width:0;border:0;border-left:2px solid var(--ink);opacity:.58}
details{background:#fffefa;border:1px solid #cbd6ce;border-radius:9px;box-shadow:0 2px 3px #1e3e3310;max-width:100%}
summary{display:flex;gap:8px;align-items:center;cursor:pointer;padding:8px 10px;list-style:none;font-weight:550;font-size:13px}
summary::-webkit-details-marker{display:none}
summary:after{content:"＋";margin-left:auto;color:var(--ink)}
i{color:var(--ink);font:600 12px system-ui;font-variant-numeric:tabular-nums;white-space:nowrap}
details[open]{flex:1 0 100%;border-color:var(--ink)}
details[open] summary:after{content:"−"}
details[open] summary,summary:hover{color:var(--ink);background:#eaf1ec;border-radius:8px}
summary:focus-visible{outline:2px solid var(--ink);border-radius:8px}
details div{padding:6px 12px 10px}
p{font-size:13px;padding:3px 0}b{color:var(--ink);margin-right:10px}
footer{padding-top:12px}
@media(max-width:780px){
main{padding:12px}.tree{display:block}.root{gap:4px;padding:10px}.root:after{left:18px;top:100%;width:0;height:24px;border:0;border-left:2px solid var(--wire)}
section{grid-template-columns:minmax(0,1fr);gap:6px;margin-left:18px;padding:12px 0 2px 16px;border-left:2px solid var(--wire)}
section:before,section:after,h2:after{display:none}
h2{justify-self:start;padding:5px 12px}h2:before{content:"";position:absolute;top:50%;right:100%;width:16px;border-top:2px solid var(--wire)}
article{margin-left:12px;padding:2px 0 2px 8px}
summary{min-height:40px;padding:6px 8px}
}
</style></head><body><main>
<header><h1>${styleLabels[profile.kind]} Skill · ${escape(profile.name)}</h1><span>点击节点展开 · ${profile.rules.length} 条候选规律</span></header>
<div class="tree"><div class="root"><small>${styleLabels[profile.kind]}</small><strong>${guide.output}</strong><code>$${escape(slug)}</code></div><div>${html}</div></div>
<footer>编号对应 methods.md，可按需组合。原片时间仅供回查。跨题材效果仍需试用确认。</footer>
</main></body></html>`;
}
