"""Keep punctuation phrasing, but give adjoining clauses a predictable breath."""
import re
from array import array
import sys

# Timing is linguistic (not scaled by a words-per-minute slider).
PAUSE_MS = {
    "，": 340, ",": 340,
    "、": 165, "；": 420, ";": 420, "：": 420, ":": 420,
    "。": 570, ".": 570, "！": 570, "!": 570, "？": 570, "?": 570,
    "…": 630, "\n": 570,
}
_CLOSERS = '”’」』）】》"\''
_DELIMITERS = re.compile(r'[，,、；;：:。.!！?？…\n]+[' + re.escape(_CLOSERS) + r']*')
_SPOKEN = re.compile(r'[^\W_]', re.UNICODE)


def phrases(text):
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    start = 0
    pending = []
    for m in _DELIMITERS.finditer(text):
        a, b = m.span()
        mark = m[0]
        before, after = text[a-1:a] if a else "", text[b:b+1]
        # Never split decimals, digit grouping, or time fields.
        if len(mark) == 1 and mark in ",，.:：" and before.isdecimal() and after.isdecimal():
            continue
        if mark == "." and before.isascii() and after.isascii() and before.isalnum() and after.isalnum():
            continue
        chunk = text[start:b].strip()
        gap = max((PAUSE_MS.get(c, 0) for c in mark), default=0)
        if _SPOKEN.search(chunk):
            pending.append([chunk, gap])
        elif pending:
            pending[-1][1] = max(pending[-1][1], gap)
        start = b
    rest = text[start:].strip()
    if _SPOKEN.search(rest):
        pending.append([rest, 0])
    if pending:
        pending[-1][1] = 0
    return pending


def _mono16(raw):
    a = array("h")
    a.frombytes(raw)
    if sys.byteorder == "big":
        a.byteswap()
    return a


def trim_edge_silence(raw, sample_rate):
    """Trim boundary padding only; retain guard samples and unvoiced onsets."""
    a = _mono16(raw)
    window = max(1, round(sample_rate * .008))
    cap = min(len(a) // 4, round(sample_rate * .48))
    guard = round(sample_rate * .016)
    # Inspect window peaks to avoid treating quiet fricatives as silence.
    lo, hi = 0, len(a)
    while lo + window <= cap and max(map(abs, a[lo:lo + window])) < 105:
        lo += window
    while len(a) - hi + window <= cap and max(map(abs, a[hi-window:hi])) < 105:
        hi -= window
    a = a[max(0, lo-guard):min(len(a), hi+guard)]
    edge = min(len(a) // 2, round(sample_rate * .004))
    for i in range(edge):
        a[i] = round(a[i] * i / edge)
        a[-1-i] = round(a[-1-i] * i / edge)
    if sys.byteorder == "big":
        a.byteswap()
    return a.tobytes()


def synthesize_with_pauses(voice, text, config, output):
    sample_rate = voice.config.sample_rate
    output.setparams((1, 2, sample_rate, 0, "NONE", "not compressed"))
    parts = phrases(text)
    if not parts:
        return
    for phrase, gap_ms in parts:
        chunks = list(voice.synthesize(phrase, syn_config=config))
        if any(c.sample_rate != sample_rate or c.sample_width != 2 or c.sample_channels != 1 for c in chunks):
            raise ValueError("Piper 返回非预期的 PCM 格式")
        raw = b"".join(c.audio_int16_bytes for c in chunks)
        if not raw:
            raise ValueError(f"Piper 未生成片段音频：{phrase[:30]}")
        output.writeframesraw(trim_edge_silence(raw, sample_rate))
        if gap_ms:
            output.writeframesraw(bytes(2 * round(sample_rate * gap_ms / 1000)))
