// Portable runtime. Keep dependency-free: the exact same source ships in each draft.
/** @typedef {{fps:number, frames:number, keys:number[][]}} Track */

/** @param {Track} track @param {number} seconds @param {{origin?:number[],scale?:number[],speed?:number}} [options] */
export function position(track, seconds, options = {}) {
  const { keys, fps } = track;
  const { speed = 1, origin = keys[0].slice(1), scale = [1, 1] } = options;
  const frame = Math.max(0, Math.min(track.frames - 1, seconds * speed * fps));
  const i = keys.findIndex(k => k[0] >= frame);
  const a = keys[Math.max(0, i - 1)], b = keys[i];
  const t = (frame - a[0]) / (b[0] - a[0] || 1);
  return [1, 2].map(d => origin[d - 1] + scale[d - 1] * (a[d] + t * (b[d] - a[d]) - keys[0][d]));
}
