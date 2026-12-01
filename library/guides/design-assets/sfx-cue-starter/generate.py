"""Reproduce the four original, procedural cues using the Python standard library."""
import json
import math
from pathlib import Path
import random
import struct
import wave

ROOT = Path(__file__).resolve().parent
RATE = 24000
TAU = 2 * math.pi

def edge(t, duration, start=.008, end=.035):
    return min(1, t / start, (duration - t) / end)

def write(name, duration, fn):
    rng = random.Random(name)
    samples = [edge(n / RATE, duration) * fn(n / RATE, rng) for n in range(round(duration * RATE))]
    normal = 0.58 / max(map(abs, samples))
    with wave.open(str(ROOT / (name + ".wav")), "wb") as handle:
        handle.setparams((1, 2, RATE, len(samples), "NONE", "not compressed"))
        handle.writeframes(b"".join(struct.pack("<h", round(x * normal * 32767)) for x in samples))

def click(t, rng):
    return (.78 * math.sin(TAU * (830*t-630*t*t)) + .22 * math.sin(TAU * 1340*t)) * math.exp(-26*t)

def settle(t, rng):
    return .65 * math.sin(TAU * (145*t-62*t*t))*math.exp(-14*t) + .35 * rng.uniform(-1,1)*math.exp(-49*t)

def sweep(t, rng):
    k=t/.45
    return (.77*math.sin(TAU*(135*t+390*t*t)) + .14*rng.uniform(-1,1)) * math.sin(math.pi*k)**1.6

def reveal(t, rng):
    return sum(scale * math.sin(TAU * freq * t) * math.exp(-decay*t)
               for scale, freq, decay in [(0.55,540,10),(.29,810,17),(.16,1085,23)])

rows = [
    ("soft-click",.18,click,"轻点击","点击、按钮确认","onset",.008),
    ("dry-settle",.24,settle,"干落点","卡片吸附、物件安放","onset",.008),
    ("air-sweep",.45,sweep,"气流扫过","转场、方向变化","peak",.225),
    ("small-reveal",.32,reveal,"短提示","信息揭示、状态变化","onset",.008),
]
if __name__ == "__main__":
    for name, duration, fn, *_ in rows:
        write(name, duration, fn)
    data = {"version":1,"origin":"本地程序合成，无第三方采样","sample_rate_hz":RATE,"channels":1,
            "clips":[{"id":name,"file":name+".wav","label":label,"usage":usage,"duration_seconds":dur,
                      "alignment":align,"suggested_anchor_seconds":at} for name,dur,_,label,usage,align,at in rows]}
    (ROOT/"pack.json").write_text(json.dumps(data,ensure_ascii=False,indent=2)+"\n",encoding="utf8")
