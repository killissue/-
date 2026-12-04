import { readFileSync } from "node:fs";
import { diffScriptParagraphs, type ParagraphMatcher } from "../../shared/script-paragraph-changes";
import type { ScriptParagraph } from "../../shared/script-paragraphs";

type Kernel = {
  memory: WebAssembly.Memory;
  alloc_words(words: number): number;
  free_words(pointer: number, words: number): void;
  match_paragraphs(pointer: number, words: number, minimum: number, lead: number): number;
};

const minimumComparisons = 4096;
const maximumWords = 1_000_000;
let loaded: Kernel | null | undefined;

function kernel(): Kernel | null {
  if (loaded !== undefined) return loaded;
  try {
    const bytes = Uint8Array.from(readFileSync(new URL("./wasm/paragraph-match.wasm", import.meta.url)));
    const exports = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    const { memory, alloc_words, free_words, match_paragraphs } = exports;
    loaded = memory instanceof WebAssembly.Memory && typeof alloc_words === "function" &&
      typeof free_words === "function" && typeof match_paragraphs === "function"
      ? exports as Kernel : null;
  } catch {
    loaded = null;
  }
  return loaded;
}

const matchWithRust: ParagraphMatcher = (previous, current, minimum, lead) => {
  if (previous.length * current.length < minimumComparisons) return null;
  const sets = [...previous, ...current];
  const words = sets.reduce((total, pairs) => total + pairs.size + 1, 3 + current.length);
  if (words > maximumWords) return null;
  const rust = kernel();
  if (!rust) return null;

  let pointer: number;
  try {
    pointer = rust.alloc_words(words);
  } catch {
    loaded = null;
    return null;
  }
  try {
    const buffer = new Uint32Array(rust.memory.buffer, pointer, words);
    buffer[0] = previous.length;
    buffer[1] = current.length;
    const vocabulary = new Map<string, number>();
    let offset = 3;
    for (const pairs of sets) {
      buffer[offset++] = pairs.size;
      for (const pair of pairs) {
        let id = vocabulary.get(pair);
        if (id === undefined) {
          id = vocabulary.size;
          vocabulary.set(pair, id);
        }
        buffer[offset++] = id;
      }
    }
    buffer[2] = vocabulary.size;
    if (!rust.match_paragraphs(pointer, words, minimum, lead)) return null;
    // The kernel can grow linear memory, invalidating earlier views.
    return new Int32Array(rust.memory.buffer, pointer + offset * 4, current.length).slice();
  } catch {
    loaded = null;
    return null;
  } finally {
    rust.free_words(pointer, words);
  }
};

export function diffServerScriptParagraphs(previous: readonly ScriptParagraph[], current: readonly ScriptParagraph[]) {
  return diffScriptParagraphs(previous, current, matchWithRust);
}
