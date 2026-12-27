"""Optional demonstration of the existing typography skill; no automated art approval."""
import argparse
import json
import pathlib
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[2]

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--font", required=True, type=pathlib.Path)
    p.add_argument("--index", type=int, default=0)
    p.add_argument("--out", required=True, type=pathlib.Path)
    a = p.parse_args()
    out = a.out
    out.mkdir(parents=True, exist_ok=True)
    bg = Image.new("RGB", (640, 360), "#122b3b")
    d = ImageDraw.Draw(bg)
    d.ellipse((414, 42, 478, 106), fill="#fae3bc")
    d.polygon([(0, 216), (145, 170), (276, 236), (480, 132), (640, 230), (640, 360), (0, 360)], fill="#305463")
    d.rectangle((0, 266, 640, 360), fill="#2a6471")
    d.polygon([(380, 244), (472, 244), (496, 217), (400, 217)], fill="#f9a366")
    d.line([(438, 218), (438, 165)], fill="#eee7d4", width=3)
    d.polygon([(440, 168), (440, 210), (483, 210)], fill="#f7e7c4")
    bg.save(out / "without-type.png")
    checker = ROOT / ".agents/skills/director-video-typography/scripts/font_check.py"
    normal = ImageFont.truetype(str(a.font), 36, index=a.index)
    cases = {
        "proposed": [{"text": "月光下的港口", "x": 40, "y": 100}],
        "outside": [{"text": "月光下的港口", "x": 500, "y": 100}],
        "missing-glyph": [{"text": "\U0010ffff", "x": 40, "y": 100}],
    }
    reports = {}
    for name, runs in cases.items():
        layout = {"safe":[24,24,616,336], "runs":[{**r,"font":str(a.font.resolve()),"index":a.index,"px":36} for r in runs]}
        fixture = out / f"{name}.json"
        fixture.write_text(json.dumps(layout, ensure_ascii=False), encoding="utf8")
        proc = subprocess.run([sys.executable,str(checker),str(fixture)], check=False, capture_output=True, text=True)
        report = json.loads(proc.stdout)
        reports[name] = {"exit_code":proc.returncode, **report}
        scene = bg.copy()
        draw = ImageDraw.Draw(scene)
        for r in runs:
            draw.text((r["x"],r["y"]),r["text"],font=normal,anchor="ls",fill="#fff2cc")
        scene.save(out / f"{name}.png")
    assert reports["proposed"]["ok"] is True, "chosen font does not cover sample, or title does not fit"
    assert reports["outside"]["ok"] is False and reports["outside"]["runs"][0]["inside"] is False
    assert reports["missing-glyph"]["ok"] is False and reports["missing-glyph"]["runs"][0]["missing"]
    summary = {
        "fixture":"original synthetic illustration, not user footage",
        "method":"real font_check.py CLI on declared text runs; Pillow same font, size, face and baseline",
        "font_file":a.font.name,"font_index":a.index,"format":[640,360],
        "checks":reports,
        "manual_pending":["scene subject visibility", "reading order", "actual target-size viewing", "final moving export and compression"]
    }
    (out/"evidence.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2)+"\n", encoding="utf8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))
if __name__ == "__main__":
    main()
