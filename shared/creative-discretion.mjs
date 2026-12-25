// Short cues, never approval gates.
export function creativeDiscretion(stage,{reference=false,revision=false,waiting=false}={}) {
  if(stage==="reverse")return "";
  if(revision||stage==="revision")return "保留已认可的部分，只改指出的问题并对照原稿。";
  if(stage==="review"||stage==="delivery")return "按目标和证据核对。偏离参考但表达更好时保留。";
  if(stage==="imagination"||stage==="idea")return reference?
    "判断参考哪一点有用，只借这一点。没有收益就自行构思。":"在明确要求内自由探索。";
  if(stage==="director")return "按观众能看懂和感受到什么选方案，无需合并所有分支。";
  return (waiting?"缺少输入只影响依赖它的部分。":"")+
    "守住明确要求和已确认的交接结果。可逆细节自行决定，可先独立构思，按需参考经验或试用库外方案。比较小样时可只改一个变量。";
}
