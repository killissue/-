"""Measure beat and onset candidates in a local, already decoded PCM clip."""
import json
import sys

import librosa
import numpy as np
import soundfile

pcm, rate = soundfile.read(sys.argv[1], dtype="float32", always_2d=True)
audio = np.mean(pcm, axis=1, dtype=np.float32)
duration_ms = round(len(audio) / rate * 1000)
hop = 256


def times(frames, limit):
    stamps = librosa.frames_to_time(frames, sr=rate, hop_length=hop)
    return sorted({int(round(value * 1000)) for value in stamps if 0 <= round(value * 1000) < duration_ms})[:limit]


beat_ms = []
onset_ms = []
bpm = None
if duration_ms >= 250 and np.max(np.abs(audio)) > 0.0001:
    envelope = librosa.onset.onset_strength(y=audio, sr=rate, hop_length=hop)
    onsets = librosa.onset.onset_detect(
        onset_envelope=envelope, sr=rate, hop_length=hop, backtrack=True
    )
    onset_ms = times(onsets, 1500)
    if len(onset_ms) >= 4:
        tempo, beats = librosa.beat.beat_track(
            onset_envelope=envelope, sr=rate, hop_length=hop, trim=True
        )
        estimate = float(np.asarray(tempo).reshape(-1)[0])
        beat_ms = times(beats, 500)
        if len(beat_ms) >= 4 and np.isfinite(estimate) and 10 <= estimate <= 400:
            bpm = round(estimate, 1)
        else:
            beat_ms = []

print(json.dumps({"version": librosa.__version__, "duration_ms": duration_ms, "bpm": bpm,
                  "beats": beat_ms, "onsets": onset_ms}, allow_nan=False))
