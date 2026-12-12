// Shared by Bun actions and the Node CLI. Never expose another stage's rule text.
export const styleStages = /** @type {const} */ (["script", "visual", "direction", "production"]);

export function stageSummary(pack) {
  const stages = styleStages.flatMap(stage => {
    const rules = pack?.stage_style?.[stage];
    const invalid = pack?.stage_style_unavailable;
    const unavailable = Array.isArray(invalid) ? invalid.filter(row => row?.stage === stage).length : 0;
    const count = Array.isArray(rules) ? rules.length : 0;
    return count || unavailable ? [{stage, count, unavailable}] : [];
  });
  return stages.length ? { style_summary: stages } : {};
}
