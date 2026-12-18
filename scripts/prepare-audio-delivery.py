"""Render an editable cue sheet, listening files and a Forma audio package."""
import argparse
from contextlib import ExitStack
import csv
import hashlib
import json
import math
import mmap
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from urllib.parse import urlparse
from uuid import UUID
import wave

import numpy as np


ROOT = Path(__file__).resolve().parent.parent
RATE = 48_000
KINDS = {"music", "sfx", "dialogue", "ambience", "mix", "other"}
ID = re.compile(r"[a-z][a-z0-9_-]{0,63}", re.I)
DIRECTORY = re.compile(r"deliverables/(?:[a-z0-9_-]+/)*[a-z0-9_-]+", re.I)


def media_tool():
    def executable(path):
        return path.is_file() and os.access(path, os.F_OK if os.name == "nt" else os.X_OK)

    path_dirs = [Path(entry.strip().strip('"')) for entry in os.environ.get("PATH", "").split(os.pathsep)]

    def from_path(name):
        if os.name == "nt" and not name.lower().endswith(".exe"):
            name += ".exe"
        return next((directory / name for directory in path_dirs
                     if directory.is_absolute() and executable(directory / name)), None)

    configured = os.environ.get("DIRECTOR_FFMPEG", "").strip()
    if configured:
        path = Path(configured)
        if path.is_absolute() and executable(path):
            return path
        if re.fullmatch(r"[a-z0-9_.-]+", configured, re.I) and (found := from_path(configured)):
            return found
        raise ValueError(f"DIRECTOR_FFMPEG 指向的本机程序无法执行：{configured}")
    name = "ffmpeg.exe" if os.name == "nt" else "ffmpeg"
    for directory in ("work/tools/media", "integrations/media/node_modules/ffmpeg-static"):
        path = ROOT / directory / name
        if executable(path):
            return path
    if found := from_path(name):
        return found
    raise ValueError("缺少本机 ffmpeg；请设置 DIRECTOR_FFMPEG，或运行 ./scripts/dependencies.ps1 -Install -Scope Media")


def decode(path):
    raw = subprocess.run([media_tool(), "-nostdin", "-v", "error", "-xerror", "-i", path,
                          "-vn", "-map", "0:a:0", "-ac", "2", "-ar", str(RATE), "-f", "f32le", "-"],
                         check=True, stdout=subprocess.PIPE).stdout
    data = np.frombuffer(raw, "<f4").reshape(-1, 2).copy()
    if not len(data) or not np.isfinite(data).all():
        raise ValueError(f"不是可解码的有限音频样本：{path}")
    return data


def write_wav(path, data):
    with wave.open(str(path), "wb") as dest:
        dest.setparams((2, 2, RATE, 0, "NONE", "not compressed"))
        for offset in range(0, len(data), 1_048_576):
            chunk = data[offset:offset+1_048_576]
            dest.writeframesraw(np.rint(np.clip(chunk, -1, 32767/32768)*32768).astype("<i2").tobytes())


def working_audio(path, samples, resources):
    file = resources.enter_context(path.open("w+b"))
    file.truncate(samples*2*4)
    region = resources.enter_context(mmap.mmap(file.fileno(), 0))
    return np.ndarray((samples, 2), dtype="<f4", buffer=region)


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def ident(value, seen):
    if not isinstance(value, str) or not ID.fullmatch(value) or value in seen:
        raise ValueError(f"标识必须可用于时间轴且同层唯一：{value}")
    seen.add(value)
    return value


def integer(value, minimum, maximum, label):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{label}超出支持范围")
    return value


def label(value):
    if not isinstance(value, str) or not 0 < len(value.strip()) <= 120:
        raise ValueError("音轨与片段需要有效名称")
    return value.strip()


def peaks(data, count=32):
    count = min(count, len(data))
    bands = [float(np.max(np.abs(part))) for part in np.array_split(data, count)]
    normal = max(bands)
    values = [round(level/normal, 4) if normal else 0 for level in bands]
    return values if len(values) > 1 else values*2


def specs(path, spec):
    directory = spec["output"]
    if not DIRECTORY.fullmatch(directory):
        raise ValueError("output 要使用 deliverables 下的新目录")
    root = (ROOT / "deliverables").resolve()
    output = (ROOT / directory).resolve()
    if output == root or not output.is_relative_to(root):
        raise ValueError("交付目录越出本地交付位置")
    frames = integer(spec["frames"], 1, 864000, "画面帧数")
    fps = integer(spec["fps"], 1, 120, "帧率")
    if frames > 7200*fps:
        raise ValueError("声音交付与成片最长两小时一致")
    return path.resolve().parent, output, directory, fps, frames


def render_clip(clip, source_dir, fps, frames):
    start = integer(clip["start_frame"], 0, frames-1, "音效起始帧")
    sync = integer(clip.get("sync_frame", start), 0, frames-1, "动作对齐帧")
    source = (source_dir / clip["file"]).resolve(strict=True)
    values = decode(source)
    first = round(start*RATE/fps)
    last = first+len(values)
    if last > round(frames*RATE/fps):
        raise ValueError(f"音效超出成片范围：{clip['id']}")
    end = round(last*fps/RATE) if abs(last-round(last*fps/RATE)*RATE/fps)<.51 else math.ceil(last*fps/RATE)
    end = min(frames, max(end, start+1))
    if not start <= sync < end:
        raise ValueError(f"动作对齐帧超出音效范围：{clip['id']}")
    gain = float(clip.get("gain_db", 0))
    pan = float(clip.get("pan", 0))
    if not math.isfinite(gain) or not -1 <= pan <= 1:
        raise ValueError(f"音量或声像无效：{clip['id']}")
    angle = (pan+1)*math.pi/4
    values *= np.asarray([math.cos(angle), math.sin(angle)])*math.sqrt(2)*10**(gain/20)
    if not np.isfinite(values).all() or np.max(np.abs(values)) >= 1:
        raise ValueError(f"单个音效会削波：{clip['id']}")
    return first, last, end, sync, gain, pan, source, values


def render(path, spec):
    source_dir, output, folder, fps, frames = specs(path, spec)
    tracks = spec["tracks"]
    if not 1 <= len(tracks) <= 16 or sum(len(track["clips"]) for track in tracks) > 384:
        raise ValueError("音轨或音效数量超出审片时间轴范围")
    if output.exists():
        raise FileExistsError(f"复混请使用新目录：{output}")
    output.parent.mkdir(parents=True, exist_ok=True)
    samples = round(frames*RATE/fps)
    with TemporaryDirectory(prefix="audio-delivery-", dir=output.parent) as temp, ExitStack() as resources:
        stage = Path(temp) / "package"
        stage.mkdir()
        total = working_audio(Path(temp)/"mix.raw", samples, resources)
        stem = working_audio(Path(temp)/"stem.raw", samples, resources)
        manifest = {"version": 1, "mix_ref": f"{folder}/full.wav", "outputs": [],
                    "audio_timeline": {"version": 1, "asset_ref": f"{folder}/cut.mp4", "fps": fps,
                                       "media_start_frame": 0, "media_frames": frames, "tracks": []}}
        if "source" in spec:
            manifest["source_sha256"] = digest((ROOT / spec["source"]["ref"]).resolve(strict=True))

        def register(name, title):
            ref = f"{folder}/{name}"
            manifest["outputs"].append({"label": title[:120], "ref": ref})
            return ref

        register("full.wav", "完整混音")
        register("cues.tsv", "音效表")
        register("audio-check.json", "音频校验记录")
        rows, used_tracks = [], set()
        for n, track in enumerate(tracks, 1):
            track_id = ident(track["id"], used_tracks)
            title, kind = label(track["label"]), track["kind"]
            clips = track["clips"]
            if kind not in KINDS or not 1 <= len(clips) <= 128:
                raise ValueError(f"音轨类型或片段数量无效：{track_id}")
            review = {"id": track_id, "label": title, "kind": kind, "clips": []}
            used_clips = set()
            stem[:] = 0
            for k, clip in enumerate(clips, 1):
                clip_id = ident(clip["id"], used_clips)
                clip_label = label(clip["label"])
                first, last, end, sync, gain, pan, source, values = render_clip(clip, source_dir, fps, frames)
                stem[first:last] += values
                name = f"cue-{n:02}-{k:03}.wav"
                write_wav(stage / name, values)
                preview = register(name, clip_label)
                review["clips"].append({"id": clip_id, "label": clip_label, "start_frame": clip["start_frame"],
                                        "end_frame": end, "preview_ref": preview, "peaks": peaks(values)})
                rows.append([track_id, clip_id, clip_label, clip["start_frame"], end, sync,
                             f"{sync/fps:.4f}", gain, pan, source.name, preview])
            if np.max(np.abs(stem)) >= 1:
                raise ValueError(f"音轨叠加会削波：{track_id}")
            total += stem
            name = f"stem-{track_id}.wav"
            write_wav(stage / name, stem)
            register(name, title + " · 分轨")
            manifest["audio_timeline"]["tracks"].append(review)
        peak = float(np.max(np.abs(total)))
        if peak >= 1:
            raise ValueError("完整混音会削波，请降低相关音轨或片段的增益")
        write_wav(stage / "full.wav", total)
        del stem, total
        with (stage / "cues.tsv").open("w", encoding="utf-8-sig", newline="") as file:
            writer = csv.writer(file, delimiter="\t")
            writer.writerow(["音轨", "音效ID", "名称", "起点帧", "结束帧", "对齐帧", "对齐秒",
                             "增益dB", "声像", "音源", "试听文件"])
            writer.writerows(sorted(rows, key=lambda row:(row[3], row[0], row[1])))
        write_json(stage / "audio-check.json", {"fps": fps, "picture_frames": frames, "sample_rate": RATE,
                   "stereo_frames": samples, "sample_peak_dbfs": round(20*math.log10(peak), 2) if peak else None,
                   "track_count": len(tracks), "cue_count": len(rows)})
        write_json(stage / "audio-package.json", manifest)
        stage.rename(output)
    return manifest


def publish(path, spec):
    _, output, folder, fps, frames = specs(path, spec)
    source = spec["source"]
    base = {key: source[key] for key in ("batch_id", "ref")}
    name = output.name.removeprefix("review-edit-")
    if folder != f"deliverables/review-edit-{name}" or str(UUID(name)) != name:
        raise ValueError("从旧片另存时，output 应为 deliverables/review-edit-<UUID>")
    request = {"edit_id": name, "run_id": source["run_id"], "base": base, "fps": fps, "audio_only": True,
               "clips": [{"source": {"kind": "asset", **base}, "start": 0, "end": frames}]}
    addr = urlparse(os.environ.get("DIRECTOR_URL", "http://127.0.0.1:18735"))
    if addr.scheme != "http" or addr.hostname not in {"127.0.0.1", "localhost"} or addr.username or addr.password:
        raise ValueError("只能发布到本机 Forma")
    target = addr._replace(path="/api/review-video-edit", query="", fragment="").geturl()
    with urlopen(Request(target, json.dumps(request).encode(), {"Content-Type": "application/json"}), timeout=300) as response:
        result = json.load(response)
    if not result.get("ok"):
        raise RuntimeError(result.get("error") or "分轨另存失败")
    return result["data"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("spec", type=Path)
    parser.add_argument("--publish-only", action="store_true", help="另存已生成的分轨包到指定原执行单")
    args = parser.parse_args()
    spec = json.loads(args.spec.read_text(encoding="utf-8-sig"))
    if args.publish_only:
        print(json.dumps(publish(args.spec, spec), ensure_ascii=False, indent=2))
    else:
        package = render(args.spec, spec)
        print(json.dumps({"package": spec["output"]+"/audio-package.json",
                          "tracks": len(package["audio_timeline"]["tracks"])}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
