/** @param {string} text */
export function reviewQuestion(text){
  if(/是否|有没有|难道|或许|可能|？/.test(text))return "画面给观众留下了哪几种解释？有没有把假设画成定论？";
  if(/然而|但|相反|不同|差异|错位|相比|却/.test(text))return "对比双方有什么共同条件？差别在哪一刻变得可见？";
  if(/因此|通过|形成|导致|使|带来|协作|从而|塑造/.test(text))return "从起因到结果，中间哪一步看得见？哪一步仍需旁白补充？";
  if(/逐渐|变化|演化|持续|成为|过程|开始/.test(text))return "同一对象发生了什么变化？运动传递了什么新信息？";
  return "暂时忽略文字和声音，画面本身提供了什么信息或情绪？";
}
