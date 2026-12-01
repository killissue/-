# 模拟说话声（mumble）配方摘录 — render_mumble 本体、落位求解与音乐下压段
#
# 出处：纸片舞台线《邮筒测谎仪》v2 的 audio/produce_audio_v2.py（Muse 侧
# ~/workspace/paper-stage-films/youtongcehuang/audio/produce_audio_v2.py）。
# 本文为逐字摘录，仅加本文件头与一处分段标记，代码未改。
# 配方源头：kit 线 Film 8《只听妈妈话的音箱》speaker-dad/produce_audio_v2.py
# 的 render_mumble（共振峰 blip 音节配方，2026-11-30 定规）。两版差异仅在
# presence 层的位置：kit 原版对 'std' 类在外层叠 +0.40*band(buf,1000,3200)，
# 纸片线把同一层收进 render_mumble 的 presence 参数（默认 0.40）。
# 依赖上下文（原文件全局，摘录未含）：numpy、scipy.io.wavfile、
# scipy.signal.butter/sosfilt、SR=48000、AUD（音频目录）、N（总采样数）、
# voice / voice_rms_voiced / voice_peak（旁白轨及其实测 RMS/峰值）。
# 摘录范围：§2b 全段（band + render_mumble + 响度纪律常数 + MUMBLES 落位表
# + 逐段增益求解 + murmur 分轨写出）；其后以分段标记接同文件 §4 的
# mumble 窗口音乐下压段（murmur_plan 由 §2b 回填）。
# ---------- 2b. dialogue mumble stem (kit recipe, speaker-dad v2) ----------
def band(x, lo, hi):
    sos = butter(2, [lo, hi], 'bandpass', fs=SR, output='sos')
    return sosfilt(sos, x).astype(np.float32)

def render_mumble(syllables, base, seed=1, rate=5.2, fall=0.0, presence=0.40):
    """Kit simulated-speech recipe (speaker-dad produce_audio_v2): formant-blip
    syllables (fundamental + 2 harmonics), pitch random-walk x0.94-1.07 per
    syllable, sin^1.5 envelopes, then a bandpassed presence layer for 'std'
    voices. Returns (buf, active_seconds); buf carries a 0.25 s tail pad."""
    rngm = np.random.default_rng(seed)
    total = syllables / rate + 0.25
    buf = np.zeros(int(total * SR), dtype=np.float32)
    f = float(base)
    for i in range(syllables):
        f *= float(rngm.uniform(0.94, 1.07))
        fi = f * (1 - fall * i / max(1, syllables - 1)) if fall else f
        d = (1.0 / rate) * float(rngm.uniform(0.6, 0.82))
        m = int(d * SR)
        tt = np.arange(m) / SR
        glide = 1 + 0.07 * np.sin(np.pi * tt / d) * (1 if i % 2 == 0 else -0.6)
        ph = np.cumsum(2 * np.pi * fi * glide) / SR
        v = np.sin(ph) + 0.55 * np.sin(2 * ph) + 0.25 * np.sin(3 * ph + 0.4)
        env = np.sin(np.pi * np.arange(m) / m) ** 1.5
        seg = (v * env * 0.45).astype(np.float32)
        a = int(i / rate * SR)
        n = max(0, min(m, len(buf) - a))
        buf[a:a + n] += seg[:n]
    if presence:
        buf = (buf + presence * band(buf, 1000, 3200)).astype(np.float32)
    return buf, syllables / rate

voice_peak = float(np.max(np.abs(voice)))
report["voice_peak_dbfs"] = round(db(voice_peak), 2)
# Standing audibility discipline: mumble window RMS within 12 dB of narration
# RMS and peak within 15 dB (kit v2 settled on peak -13 dB rel narration peak;
# v1 of speaker-dad at ~-20 dB was rejected by the user's ear as inaudible).
MURMUR_RMS_GAP_DB = 9.5
MURMUR_PEAK_MIN_GAP_DB = 11.0
MUMBLES = [
    # key, t0, render kwargs, dialogue point (clause spans from voice-envelope pauses)
    ("marco_brag1",   8.87, dict(syllables=11, base=138, rate=5.2, seed=41),
     "S3 Marco: wo jinzao yi kouqi pao le shi gongli"),
    ("marco_fish_a", 22.37, dict(syllables=7, base=142, rate=5.2, seed=42),
     "S6 Marco: wo diao guo yi tiao da yu"),
    ("marco_fish_b", 25.53, dict(syllables=4, base=147, rate=5.7, seed=43),
     "S6 Marco: you zheme da"),
    ("marco_mayor_a", 31.37, dict(syllables=8, base=136, rate=5.6, seed=44),
     "S8 Marco: wo he shizhang shi lao pengyou"),
    ("marco_mayor_b", 34.60, dict(syllables=8, base=140, rate=5.9, seed=45),
     "S8 Marco: shang libai hai yiqi he cha"),
    ("pete_verdict", 48.60, dict(syllables=7, base=102, rate=4.3, fall=0.10, seed=46, presence=0.25),
     "S11 Pete: zhe qizi, kending huai le"),
]
murmur = np.zeros(N, dtype=np.float32)
murmur_plan = []
tgt_rms = voice_rms_voiced * 10 ** (-MURMUR_RMS_GAP_DB / 20)
peak_cap = voice_peak * 10 ** (-MURMUR_PEAK_MIN_GAP_DB / 20)
for key, t0, kw, line in MUMBLES:
    buf, active = render_mumble(**kw)
    a = int(t0 * SR)
    b = int((t0 + active) * SR)
    g = tgt_rms / max(rms(buf[:b - a]), 1e-9)
    bpk = float(np.max(np.abs(buf)))
    if bpk * g > peak_cap:
        g = peak_cap / bpk
    murmur[a:a + len(buf)] += buf * g
    w_rms = rms(murmur[a:b])
    w_pk = float(np.max(np.abs(murmur[a:b])))
    murmur_plan.append({"key": key, "t0": round(t0, 2), "t1": round(t0 + active, 2),
                        "line": line, "gain": round(float(g), 3),
                        "rms_gap_db": round(db(voice_rms_voiced) - db(w_rms), 2),
                        "peak_gap_db": round(db(voice_peak) - db(w_pk), 2)})
    print(f"mumble {key}: {t0:.2f}-{t0 + active:.2f}s  RMS gap "
          f"{murmur_plan[-1]['rms_gap_db']} dB  peak gap {murmur_plan[-1]['peak_gap_db']} dB")
report["mumbles"] = murmur_plan
wavfile.write(f"{AUD}/murmur_stem.wav", SR, murmur.astype(np.float32))
# ===== 以下摘自同文件 §4（ducking 段）：mumble 窗口内音乐再下压约 4 dB =====
# v2: dip the bed a further ~4 dB under dialogue-mumble windows (kit v2 practice)
dip = np.ones(N, dtype=np.float32)
for p in murmur_plan:
    a = max(0, int((p["t0"] - 0.05) * SR))
    b = min(N, int((p["t1"] + 0.10) * SR))
    dip[a:b] = 10 ** (-4.0 / 20)
dwin = int(0.15 * SR)
dip = np.convolve(dip, np.ones(dwin) / dwin, mode="same")
gain = gain * dip
