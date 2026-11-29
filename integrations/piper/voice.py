"""Install/check the bundled voice and synthesize offline with the local Piper runtime."""
import argparse
import hashlib
import importlib.metadata
import io
import json
import re
import shutil
import sys
import tarfile
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SETUP = json.loads((ROOT / "model.json").read_text(encoding="utf-8"))
MODEL_DIR = ROOT / "models" / SETUP["id"]
MODEL = MODEL_DIR / f"{SETUP['id']}.onnx"


def digest(path):
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def verify_model():
    for name, expected in SETUP["files"].items():
        path = MODEL_DIR / name
        if not path.is_file() or digest(path) != expected:
            raise ValueError(f"语音文件缺失或校验失败，请重装 Voice：{path}")


def install_model(archive):
    if digest(archive) != SETUP["sha256"]:
        raise ValueError("语音模型压缩包的 SHA-256 校验失败")
    MODEL_DIR.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:bz2") as source, tempfile.TemporaryDirectory(dir=MODEL_DIR.parent) as directory:
        staging = Path(directory)
        for name, expected in SETUP["files"].items():
            member = source.getmember(f"vits-piper-{SETUP['id']}/{name}")
            if not member.isfile():
                raise ValueError(f"语音压缩包项目不是文件：{name}")
            with source.extractfile(member) as data, (staging / name).open("wb") as target:
                shutil.copyfileobj(data, target)
            if digest(staging / name) != expected:
                raise ValueError(f"语音模型文件校验失败：{name}")
        MODEL_DIR.mkdir(exist_ok=True)
        for name in SETUP["files"]:
            (staging / name).replace(MODEL_DIR / name)


def check_runtime():
    import onnxruntime
    import piper

    venv = (ROOT / "venv").resolve()
    if Path(sys.prefix).resolve() != venv:
        raise ValueError(f"请使用 Piper 独立环境：{venv}")
    requirements = (ROOT / "requirements.txt").read_text(encoding="utf-8").splitlines()
    for requirement in requirements:
        name, expected = requirement.split("==")
        installed = importlib.metadata.version(name)
        if installed != expected:
            raise ValueError(f"{name} 需要版本 {expected}，当前为 {installed}")
    for package in (piper, onnxruntime):
        if not Path(package.__file__).resolve().is_relative_to(venv):
            raise ValueError(f"{package.__name__} 从 Piper 独立环境外加载")
    if "CPUExecutionProvider" not in onnxruntime.get_available_providers():
        raise ValueError("当前 Piper 环境缺少 ONNX Runtime CPU 后端")


def speak(args):
    from piper import PiperVoice, SynthesisConfig

    content = args.input.read_text(encoding="utf-8-sig").strip()
    if args.batch:
        items = json.loads(content)
        if not isinstance(items, dict) or not items:
            raise ValueError("批量输入应该是一个非空 JSON 对象，用片段名对应文案")
        if any(not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", name, re.ASCII) for name in items):
            raise ValueError("片段名应使用 1–64 个小写字母、数字、下划线或连字符")
        jobs = [(text, args.output / f"{name}.wav") for name, text in items.items()]
    else:
        if args.output.suffix.lower() != ".wav":
            raise ValueError("输出文件扩展名须为 .wav")
        jobs = [(content, args.output)]
    for text, path in jobs:
        if not isinstance(text, str) or not text.strip():
            raise ValueError(f"缺少待配音的文案：{path.name}")
        if path.exists():
            raise FileExistsError(f"输出已存在，请换一个路径：{path}")

    verify_model()
    voice = PiperVoice.load(MODEL, use_cuda=False)
    config = SynthesisConfig(length_scale=1 / args.speed)
    for text, path in jobs:
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as output:
            voice.synthesize_wav(text, output, syn_config=config)
        buffer.seek(0)
        with wave.open(buffer, "rb") as output:
            if output.getnframes() == 0:
                raise ValueError(f"Piper 未生成音频：{path.name}")
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("xb") as output:
            output.write(buffer.getbuffer())
        print(f"WAV: {path}", flush=True)


def main():
    parser = argparse.ArgumentParser()
    modes = parser.add_subparsers(dest="command", required=True)
    modes.add_parser("check")
    install = modes.add_parser("install-model")
    install.add_argument("archive", type=Path)
    speech = modes.add_parser("speak", help="将 UTF-8 文稿合成为本地 WAV")
    speech.add_argument("input", type=Path)
    speech.add_argument("output", type=Path)
    speech.add_argument("--batch", action="store_true", help="读片段名到文案的 JSON，输出为目录")
    speech.add_argument("--speed", type=float, default=1.0, help="语速倍率，0.5 到 2")
    args = parser.parse_args()
    try:
        if args.command == "install-model":
            install_model(args.archive)
        elif args.command == "check":
            check_runtime()
            verify_model()
            print(f"Piper CPU / {SETUP['id']} / {MODEL_DIR}")
        else:
            if not 0.5 <= args.speed <= 2:
                parser.error("--speed 须介于 0.5 和 2")
            speak(args)
    except (ValueError, OSError, KeyError, RuntimeError, ImportError) as exc:
        parser.exit(1, f"Piper: {exc}\n")


if __name__ == "__main__":
    main()

