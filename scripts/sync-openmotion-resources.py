"""Build the local resource catalog from a trusted OpenMotion Git checkout."""

import hashlib
import io
import json
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parent.parent
DESTINATION = ROOT / "library" / "guides" / "openmotion"
PUBLIC_PATH = "/guides/openmotion/"
UPSTREAM = "https://github.com/nexu-io/openmotion"
PRODUCT_STORY = "packages/motion-package/examples/product-story"


def text(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def words(*values):
    return list(dict.fromkeys(filter(None, (
        word.strip()
        for value in values
        for word in (re.split(r"[,，、;；]", value) if isinstance(value, str) else value or [])
    ))))


class Repository:
    def __init__(self, directory, ref):
        self.directory = directory
        self.commit = self.git("rev-parse", "--verify", ref + "^{commit}").decode().strip()

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.directory), *args])

    def url(self, path, mode="blob"):
        return f"{UPSTREAM}/{mode}/{self.commit}/{path}"

    def read_json(self, path):
        return json.loads(self.git("show", f"{self.commit}:{path}"))

    def selected(self, paths):
        data = self.git("archive", "--format=zip", self.commit, "--", *paths)
        with ZipFile(io.BytesIO(data)) as archive:
            return {
                item.filename: archive.read(item)
                for item in archive.infolist()
                if not item.is_dir()
            }


def write_asset(name, data):
    destination = DESTINATION / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(destination.suffix + ".next")
    temporary.write_bytes(data)
    temporary.replace(destination)
    return PUBLIC_PATH + name


def package(repo, resource_id, folder, paths, notices, runtime_note, poster=None):
    blobs = repo.selected([*paths, *notices.values()])
    files = {path.removeprefix(folder + "/"): blobs[path] for path in blobs if path.startswith(folder + "/")}
    if not files:
        raise ValueError(f"No source files for {resource_id}")
    for path, data in files.items():
        if data.startswith(b"version https://git-lfs.github.com/spec/v1"):
            raise ValueError(f"Missing LFS content in {resource_id}: {path}")
    if poster:
        poster_name = f"{resource_id}-{repo.commit[:7]}.jpg"
        poster_url = write_asset("posters/" + poster_name, files[poster])
    else:
        poster_url = None
    for name, path in notices.items():
        files[name] = blobs[path]
    files["DIRECTOR-SOURCE.txt"] = (
        f"OpenMotion source\n{repo.url(folder, 'tree')}\nRevision: {repo.commit}\n{runtime_note}\n"
    ).encode("utf-8")
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        for name, content in sorted(files.items()):
            info = ZipInfo(PurePosixPath(resource_id, name).as_posix())
            info.compress_type = ZIP_DEFLATED
            archive.writestr(info, content)
    data = buffer.getvalue()
    archive_url = write_asset(f"source/{resource_id}-{repo.commit[:7]}.zip", data)
    return {"archive": archive_url, "poster": poster_url, "archiveSha256": hashlib.sha256(data).hexdigest()}


def native_templates(repo):
    # 只打包实际随导演台交付的本地源码，不导入外链目录。
    names = {
        "decision-tree": ("Decision Tree · 分支流程图", "用节点和连线逐层揭示选择路径。", "节点名称、分支和颜色。"),
        "nyt-graph": ("NYT Graph · 编辑风格数据图表", "先建立坐标和上下文，再依次揭示折线与文字。", "数据、轴标签、注释和标题。"),
    }
    resources = []
    for slug, (title, summary, replace) in names.items():
        folder = "template-library/" + slug
        item = repo.read_json(folder + "/registry-item.json")
        resource = {
            "id": slug, "kind": "local", "title": title, "summary": summary,
            "keywords": words(item.get("description"), "模板,HyperFrames,动效"), "duration": item["duration"],
            **item["dimensions"], "source": repo.url(folder, "tree"),
            "author": "HeyGen HyperFrames", "replace": replace,
            "note": "包括原生合成、字体、GSAP 和各自许可证。编辑和导出使用 HyperFrames。",
        }
        resource.update(package(
            repo, slug, folder, [folder], {"LICENSE": "template-library/LICENSE", "NOTICE.md": "template-library/NOTICE.md"},
            "Native HyperFrames project. This source archive includes its local runtime assets; engine tooling is separate.",
            poster="poster.jpg",
        ))
        resources.append(resource)
    return resources


def product_story_resource(repo):
    slug = "product-story-package"
    return {
        "id": slug, "kind": "design", "title": "Product Story · 产品叙事素材包",
        "summary": "包括 DESIGN.md、MOTION.md、素材清单及产品与教程两份内容预设。",
        "keywords": ["产品说明", "镜头结构", "Motion Package", "预设", "产品叙事"],
        "source": repo.url(PRODUCT_STORY, "tree"),
        "note": "内容与设计规范的可复用样例。可用上游工具校验包结构。",
        **package(repo, slug, PRODUCT_STORY, [PRODUCT_STORY], {},
                  "Portable creative specification and presets. The original tool stays in the upstream repository."),
    }


def build(repo):
    resources = native_templates(repo) + [product_story_resource(repo)]
    encoded = json.dumps({"commit": repo.commit, "resources": [
        {key: value for key, value in item.items() if value is not None and value != ""}
        for item in resources
    ]}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    write_asset("catalog.json", encoded + b"\n")
    write_asset("LICENSE-openmotion.txt", repo.git("show", repo.commit + ":LICENSE"))
    print(json.dumps({"commit": repo.commit, "entries": len(resources), "bytes": len(encoded)}))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python scripts/sync-openmotion-resources.py OPENMOTION_CHECKOUT COMMIT")
    build(Repository(Path(sys.argv[1]).resolve(strict=True), sys.argv[2]))
