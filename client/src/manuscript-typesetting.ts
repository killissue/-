// Only short, explicit number–unit groups. Do not change the source, match
// arbitrary prose, or join tokens across tabs / paragraph breaks.
export function manuscriptUnitGroups(text:string) {
  const pattern=/(?<![A-Za-z\p{N}_.])[-+−]?\d{1,8}(?:\.\d{1,4})?[ \u00a0\u202f](?:fps|kHz|MHz|GHz|Hz|dB|km\/h|km|cm|mm|ms|MB|GB|px|°C|%|s)(?![A-Za-z0-9_])/gu;
  // Start of Chinese text is an ordinary boundary, including inline “以24 fps播放”.
  // Restrict only Latin letters and numbers on the left to avoid matching IDs.
  return Array.from(text.matchAll(pattern), m=>({
    start:m.index!,end:m.index!+m[0].length,
  }));
}
