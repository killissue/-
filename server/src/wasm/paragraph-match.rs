// Rebuild from the project root with the Rust 1.85.1 wasm32-unknown-unknown target:
// rustc --edition=2021 --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 -C panic=abort -C strip=symbols server/src/wasm/paragraph-match.rs -o server/src/wasm/paragraph-match.wasm
//
// The caller owns one buffer of u32 words: three counts (old, new, vocabulary),
// length-prefixed sets of unique bigram IDs (old first), then one output word
// per new paragraph. u32::MAX denotes no reliable correspondence.
use std::{ptr, slice};

#[derive(Clone, Copy, Default)]
struct Best {
    index: u32,
    score: f64,
    runner_up: f64,
}

impl Best {
    fn consider(&mut self, index: usize, score: f64) {
        if score > self.score {
            self.runner_up = self.score;
            self.index = index as u32;
            self.score = score;
        } else {
            self.runner_up = self.runner_up.max(score);
        }
    }

    fn reliable(self, minimum: f64, lead: f64) -> bool {
        self.score >= minimum && self.score - self.runner_up >= lead
    }
}

fn read_sets<'a>(mut words: &'a [u32], count: usize, vocabulary: u32) -> Option<(Vec<&'a [u32]>, &'a [u32])> {
    if count > words.len() {
        return None;
    }
    let mut sets = Vec::with_capacity(count);
    for _ in 0..count {
        let (&len, remaining) = words.split_first()?;
        let len = len as usize;
        let set = remaining.get(..len)?;
        if set.iter().any(|&id| id >= vocabulary) {
            return None;
        }
        sets.push(set);
        words = &remaining[len..];
    }
    Some((sets, words))
}

fn match_sets(words: &mut [u32], minimum: f64, lead: f64) -> Option<()> {
    let &[old_count, new_count, vocabulary] = words.get(..3)? else {
        return None;
    };
    let old_count = old_count as usize;
    let new_count = new_count as usize;
    let output_start = words.len().checked_sub(new_count)?;
    if output_start < 3 || vocabulary as usize > output_start - 3 {
        return None;
    }
    let (input, result) = words.split_at_mut(output_start);
    let (previous, remaining) = read_sets(&input[3..], old_count, vocabulary)?;
    let (current, remaining) = read_sets(remaining, new_count, vocabulary)?;
    if !remaining.is_empty() {
        return None;
    }

    let mut postings: Vec<Vec<usize>> = vec![Vec::new(); vocabulary as usize];
    for (index, paragraph) in previous.iter().enumerate() {
        for &id in *paragraph {
            postings[id as usize].push(index);
        }
    }
    let mut from_previous = vec![Best::default(); old_count];
    let mut from_current = vec![Best::default(); new_count];
    let mut counts = vec![0usize; old_count];
    for (index, paragraph) in current.iter().enumerate() {
        for &id in *paragraph {
            for &candidate in &postings[id as usize] {
                counts[candidate] += 1;
            }
        }
        for (candidate, count) in counts.iter_mut().enumerate() {
            let shared = std::mem::take(count);
            if shared == 0 {
                continue;
            }
            let score = shared as f64 / (paragraph.len() + previous[candidate].len() - shared) as f64;
            from_current[index].consider(candidate, score);
            from_previous[candidate].consider(index, score);
        }
    }
    for (index, (&best, slot)) in from_current.iter().zip(result).enumerate() {
        *slot = u32::MAX;
        if best.reliable(minimum, lead) {
            let reverse = from_previous[best.index as usize];
            if reverse.index as usize == index && reverse.reliable(minimum, lead) {
                *slot = best.index;
            }
        }
    }
    Some(())
}

#[no_mangle]
pub extern "C" fn alloc_words(len: usize) -> *mut u32 {
    Box::into_raw(vec![0; len].into_boxed_slice()) as *mut u32
}

// The caller passes a live allocation from alloc_words of exactly this length.
#[no_mangle]
pub unsafe extern "C" fn free_words(words: *mut u32, len: usize) {
    drop(Box::from_raw(ptr::slice_from_raw_parts_mut(words, len)));
}

// The caller retains ownership and does not access the buffer until this returns.
#[no_mangle]
pub unsafe extern "C" fn match_paragraphs(
    words: *mut u32,
    len: usize,
    minimum: f64,
    lead: f64,
) -> u32 {
    u32::from(match_sets(slice::from_raw_parts_mut(words, len), minimum, lead).is_some())
}
