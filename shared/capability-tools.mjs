// A command name is evidence only when the adapter observed that executable.
const aliases = new Map([
  ["67js", "viz3d"],
  ["ffmpeg", "ffmpeg-editing"],
  ["piper", "piper-voice"],
]);

/** @param {string} tool */
export function toolSlugs(tool) {
  const alias = aliases.get(tool);
  return alias ? [tool, alias] : [tool];
}
