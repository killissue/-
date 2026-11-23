type LineMatch = [before: number, after: number];
export type ScriptChange = { oldStart: number; newStart: number; removed: string[]; added: string[] };

function uniqueLines(lines: string[], start: number, end: number) {
  const indices = new Map<string, number>();
  for (let i = start; i < end; i++) {
    const line = lines[i]!;
    if (line.trim()) indices.set(line, indices.has(line) ? -1 : i);
  }
  return indices;
}

function unchangedLines(before: string[], after: string[]) {
  const matches: LineMatch[] = [];
  let start = 0, endBefore = before.length, endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) {
    matches.push([start, start]);
    start++;
  }
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  const height = endBefore - start, width = endAfter - start;
  if (height && width && (height + 1) * (width + 1) <= 2_000_000) {
    const stride = width + 1;
    const lengths = new Uint32Array((height + 1) * stride);
    for (let i = height - 1; i >= 0; i--) {
      for (let j = width - 1; j >= 0; j--) {
        const at = i * stride + j;
        lengths[at] = before[start + i] === after[start + j] ? lengths[at + stride + 1]! + 1
          : Math.max(lengths[at + stride]!, lengths[at + 1]!);
      }
    }
    let i = 0, j = 0;
    while (i < height && j < width) {
      const at = i * stride + j;
      if (before[start + i] === after[start + j]) matches.push([start + i++, start + j++]);
      else if (lengths[at + stride]! >= lengths[at + 1]!) i++;
      else j++;
    }
  } else if (height && width) {
    // Unique lines keep separated changes readable without a quadratic table on large documents.
    const oldIndices = uniqueLines(before, start, endBefore), newIndices = uniqueLines(after, start, endAfter);
    let last = start - 1;
    for (const [line, oldIndex] of oldIndices) {
      const newIndex = newIndices.get(line);
      if (oldIndex >= 0 && newIndex !== undefined && newIndex > last) {
        matches.push([oldIndex, newIndex]);
        last = newIndex;
      }
    }
  }
  while (endBefore < before.length) matches.push([endBefore++, endAfter++]);
  return matches;
}

export function scriptChanges(previous: string, next: string): ScriptChange[] {
  const before = previous ? previous.split("\n") : [];
  const after = next ? next.split("\n") : [];
  const changes: ScriptChange[] = [];
  let i = 0, j = 0;
  const matches = unchangedLines(before, after);
  matches.push([before.length, after.length]);
  for (const [oldIndex, newIndex] of matches) {
    if (oldIndex > i || newIndex > j) changes.push({ oldStart: i + 1, newStart: j + 1,
      removed: before.slice(i, oldIndex), added: after.slice(j, newIndex) });
    i = oldIndex + 1;
    j = newIndex + 1;
  }
  return changes;
}
