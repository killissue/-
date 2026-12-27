/** Join existing evidence only. Never assign a sample in a gap to a nearby line.
 * @param {{stillness?: Record<string,{longest_seconds:number[][]}>, visual?: {examples_seconds:number[][]}}} evidence
 * @param {Array<{start:number,end:number,sheet:number,row:number,text:string,scene?:string,intent?:string,question?:string}>} rows
 */
export function reviewFocus(evidence, rows = []) {
  const {stillness,visual} = evidence;
  const cues = rows.filter(r => Number.isFinite(r?.start) && Number.isFinite(r.end) && r.end > r.start);
  const at = t => cues.find(r => r.start <= t && t < r.end);
  const anchors = new Map();
  function anchor(cue) {
    if (!cue) return null;
    const key = cue.sheet + "/" + cue.row;
    anchors.set(key, {
      seconds: [cue.start, cue.end], scene: cue.scene, text: cue.text,
      intent: cue.intent, question: cue.question
    });
    return key;
  }
  const holds = [];
  for (const region of ["middle", "whole"]) {
    for (const [start,end] of stillness?.[region]?.longest_seconds ?? []) {
      const overlap = h => Math.min(end,h.end) - Math.max(start,h.start);
      // Keep both original ranges when the two detectors describe the same hold.
      const same = holds.find(h => !h.ranges[region] &&
        overlap(h) >= .75 * Math.max(end-start,h.end-h.start));
      if (same) {
        same.ranges[region] = [start,end];
        same.start = Math.min(start,same.start);
        same.end = Math.max(end,same.end);
      } else holds.push({start,end,ranges:{[region]:[start,end]}});
    }
  }
  // Ignore a few frames across a cut, but retain brief cues.
  function coversLine(start, end, cue) {
    const covered = Math.min(end,cue.end) - Math.max(start,cue.start);
    return covered >= Math.min(.25, (cue.end-cue.start)/2);
  }
  const pauses = holds.sort((a,b) => a.start-b.start).map(({start,end,ranges}) => ({
    ranges, lines: cues.filter(r => coversLine(start,end,r)).map(anchor)
  }));
  const echoes = (visual?.examples_seconds ?? []).map(([a,b]) => ({
    seconds:[a,b], lines:[anchor(at(a)),anchor(at(b))]
  }));
  return {
    pauses, echoes, lines:Object.fromEntries(anchors),
    guide:"按图版页/行回看原片。停顿关联至少重合 0.25 秒或半句时长的图版。空引用表示没有对应采样台词。先看停顿是否给足阅读时间，再比较相似构图是否传达不同信息。轮廓相似不能证明素材复用。若关键过程缺失，可任选一处试改，同时间段对照复测，也可保留原样。"
  };
}
