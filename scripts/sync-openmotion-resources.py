"""Build the local resource catalog from a trusted OpenMotion Git checkout."""

import hashlib
import io
import json
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


ROOT = Path(__file__).resolve().parent.parent
DESTINATION = ROOT / "library" / "guides" / "openmotion"
PUBLIC_PATH = "/guides/openmotion/"
UPSTREAM = "https://github.com/nexu-io/openmotion"
CATALOG = "library/templates/catalog"
REMIX = "library/skills/openmotion-design-remix"
BRAND_KITS = "library/brand-kits"
PRODUCT_STORY = "packages/motion-package/examples/product-story"
EXCLUDED_IDS = ROOT / "scripts" / "openmotion-excluded-ids.json"


def text(value):
    return " ".join(value.split()) if isinstance(value, str) else ""


def words(*values):
    return list(dict.fromkeys(filter(None, (
        word.strip()
        for value in values
        for word in (re.split(r"[,，、;；]", value) if isinstance(value, str) else value or [])
    ))))


def https(value):
    if isinstance(value, str) and value.startswith("https://"):
        host = urlsplit(value)
        if host.hostname and not host.username and not host.password and not re.search(r"\s", value):
            return value
    return None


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


def number(value):
    try:
        parsed = float(value)
        return parsed if 0 < parsed < 100_000 else None
    except (TypeError, ValueError):
        return None


def catalog_resources(repo):
    ids = repo.read_json(CATALOG + "/catalog.json")["templateIds"]
    paths = [f"{CATALOG}/{slug}/template.json" for slug in ids]
    blobs = repo.selected(paths)
    resources = []
    for slug, path in zip(ids, paths, strict=True):
        item = json.loads(blobs[path])
        entry = item["entry"]
        translated = item["locales"].get("zh-CN", {})
        original = entry["original"]
        chinese = {**original, **translated.get("original", {})}
        editable = any(file["path"] == "index.html" for file in entry.get("files", []))
        folder = f"{CATALOG}/{slug}"
        result = {
            "id": slug,
            "kind": "editable" if editable else "reference",
            "title": text(chinese.get("templateName")) or slug,
            "summary": text(chinese.get("summary"))[:260] or "查看上游制作资料与来源。",
            "author": text(entry.get("brand")) or text(chinese.get("author")),
            "keywords": words(original.get("templateName"), entry.get("brand"), chinese.get("motionTags"),
                              chinese.get("visualPresentation"), chinese.get("promotionalUseCases"), entry.get("industries")),
            "duration": number(chinese.get("durationSeconds")),
            "width": entry.get("width"),
            "height": entry.get("height"),
            "source": repo.url(folder, "tree"),
            "guide": repo.url(folder + "/source/motion.md"),
            "original": https(chinese.get("sourceUrl")) or https(original.get("sourceUrl")),
            "preview": https(entry.get("previewUrl")),
            "note": "上游提供工程文件。本机编辑和渲染待验证，原片素材按来源使用。" if editable else
                    "可学习结构、节奏和动效。原片、商标和素材保留原有权利。",
        }
        if slug == "motion-orbit-launch":
            result.update(
                kind="local", title="Orbit Launch · 轨道发布标题",
                summary="6 秒原创标题动效。沿轨道移动的信号先落位，再揭示主标题与副标题。",
                keep="信号落位 → 主标题 → 副标题，结尾预留至少两秒阅读时间。",
                replace="主标题（最多 24 个英文字符）、副标题（最多 48 个英文字符）、强调色。",
                note="压缩包内的 source/preview.html 可离线播放和拖动时间。源码示例遵循 Apache-2.0。",
                guide=repo.url(folder + "/source/motion.md"), original=None,
            )
            result.update(package(
                repo, slug, folder, [folder], {"LICENSE": "LICENSE"},
                "Interactive HTML starter. Open source/preview.html from the extracted folder.",
                poster="source/assets/poster.jpg",
            ))
            preview = f"previews/{slug}-{repo.commit[:7]}.mp4"
            if (DESTINATION / preview).is_file():
                result["preview"] = PUBLIC_PATH + preview
        resources.append(result)
    return resources


def native_templates(repo):
    names = {
        "decision-tree": ("Decision Tree · 分支流程图", "用节点和连线逐层揭示选择路径。", "节点名称、分支和颜色。"),
        "nyt-graph": ("NYT Graph · 编辑风格数据图表", "先建立坐标和上下文，再依次揭示折线与文字。", "数据、轴标签、注释和标题。"),
        "product-promo": ("Product Promo · 多镜头产品展示", "用标志、界面和镜头衔接展示功能。", "换用本项目界面和品牌资源。"),
        "openmotion-welcome": ("OpenMotion Welcome · 欢迎短片", "适合学习文案入场、画面过渡和 3D 标志揭示。", "品牌、配乐和背景画面。"),
    }
    resources = []
    for slug, (title, summary, replace) in names.items():
        folder = "template-library/" + slug
        item = repo.read_json(folder + "/registry-item.json")
        local = slug in {"decision-tree", "nyt-graph"}
        resource = {
            "id": slug, "kind": "local" if local else "editable", "title": title, "summary": summary,
            "keywords": words(item.get("description"), "模板,HyperFrames,动效"), "duration": item["duration"],
            **item["dimensions"], "source": repo.url(folder, "tree"),
            "author": "OpenMotion contributors" if slug == "openmotion-welcome" else "HeyGen HyperFrames",
            "replace": replace,
            "note": "包括原生合成、字体、GSAP 和各自许可证。编辑和导出使用 HyperFrames。"
                    if local else "在上游查看原工程和许可。品牌图形、参考画面及音乐按原来源使用。",
        }
        if local:
            resource.update(package(
                repo, slug, folder, [folder], {"LICENSE": "template-library/LICENSE", "NOTICE.md": "template-library/NOTICE.md"},
                "Native HyperFrames project. This source archive includes its local runtime assets; engine tooling is separate.",
                poster="poster.jpg",
            ))
        resources.append(resource)
    return resources


def library_recipes(repo):
    pathspec = "library/skills"
    skill_paths = repo.git("ls-tree", "-r", "--name-only", repo.commit, "--", pathspec, "skills").decode().splitlines()
    skill_paths = [path for path in skill_paths if re.fullmatch(r"(?:library/)?skills/openmotion-[a-z0-9-]+/SKILL\.md", path)]
    blobs = repo.selected(skill_paths)
    localized = dict((slug, title) for title, slug in re.findall(
        r"\[([^\]]+)\]\(skills/(openmotion-[a-z0-9-]+)/SKILL\.md\)",
        repo.git("show", repo.commit + ":library/README.zh-CN.md").decode(),
    ))
    resources = []
    for path in skill_paths:
        slug = path.split("/")[-2]
        content = blobs[path].decode("utf-8-sig")
        frontmatter, _, body = content.removeprefix("---\n").partition("\n---")
        description = re.search(r"(?ms)^description:\s*(.*?)(?=^\w[\w-]*:|\Z)", frontmatter)
        heading = re.search(r"(?m)^# (.+)$", body)
        summary = re.sub(r"^(?:[>|][-+]?\s*|OpenMotion —\s*)+", "", text(description[1])) if description else ""
        resources.append({
            "id": slug, "kind": "recipe",
            "title": localized.get(slug) or (heading[1].removeprefix("OpenMotion · ") if heading else slug),
            "summary": summary[:260] or "按需阅读该流程和配套示例。",
            "keywords": words(slug.replace("-", " "), "Skill,制作方法,配方"),
            "source": repo.url(path.rpartition("/")[0], "tree"), "guide": repo.url(path),
            "note": "作为创作资料按需阅读。配套样例和依赖见来源目录。",
        })
    for case in repo.read_json(REMIX + "/cases.json"):
        slug = case["id"]
        resources.append({
            "id": "remix-" + slug, "kind": "editable", "title": case["titleZh"],
            "summary": "带源码的动效改编示例，适合保留原有运动并换成自己的内容。",
            "keywords": words(case["titleEn"], slug.replace("-", " "), "Motion Design Remix,改编,动效"),
            "keep": case["keepZh"], "replace": case["replaceZh"],
            "source": repo.url(REMIX, "tree"),
            "guide": repo.url(f"{REMIX}/references/{slug}/MOTION_DESIGN.md"),
            "note": "源码、参数预设和依赖见上游包。素材权利以该包 NOTICE 为准。",
        })
    return resources


def design_resources(repo):
    entries = [
        ("title-reveal", "标题揭示组件", "拆解标题出现、保持和退出的节奏，可用在片头和转场。", "library/components/title-reveal/README.md"),
        ("ink-water", "Ink & Water · 水墨动效体系", "记录字体、构图、材质、运动与声音的搭配方式。", "library/design-systems/ink-water/MOTION_DESIGN.md"),
        ("motion-brandkit", "OpenMotion 品牌规范样例", "查看品牌语气、材质使用与标志等规范如何组织。", "library/brandkits/openmotion/BRANDKIT.md"),
        ("motion-md", "Motion.md · 动效说明格式", "记录镜头结构、节奏、转场、可换素材与审片检查。", "docs/motion-md.md"),
        ("presenter-tech", "Presenter Tech · 口播技术展示", "垫片、字幕、口播和产品截图搭配的完整制作参考。", "library/templates/presenter-tech/README.md"),
        ("motion-package", "Motion Package · 便携创作包", "用清单组合设计说明、动效结构、资产、预设与依赖。", "docs/motion-package-spec.md"),
    ]
    resources = [
        {"id": slug, "kind": "design", "title": name, "summary": desc,
         "keywords": words("组件,品牌,动效,规范", slug.replace("-", " ")), "source": repo.url(path)}
        for slug, name, desc, path in entries
    ]
    resources.append({
        "id": "product-story-package", "kind": "design", "title": "Product Story · 产品叙事素材包",
        "summary": "包括 DESIGN.md、MOTION.md、素材清单及产品与教程两份内容预设。",
        "keywords": ["产品说明", "镜头结构", "Motion Package", "预设", "产品叙事"],
        "source": repo.url(PRODUCT_STORY, "tree"),
        "note": "内容与设计规范的可复用样例。可用上游工具校验包结构。",
        **package(repo, "product-story-package", PRODUCT_STORY, [PRODUCT_STORY], {},
                  "Portable creative specification and presets. The original tool stays in the upstream repository."),
    })
    for kit in repo.read_json(BRAND_KITS + "/catalog.json")["entries"]:
        slug = kit["id"]
        resources.append({
            "id": "brand-kit-" + slug, "kind": "design", "title": kit["name"] + " · 品牌样式",
            "summary": "配色、字体和组件样式参考 · " + kit["category"],
            "keywords": words("品牌,设计系统,Brand Kit", kit["tags"], kit["appearance"], kit["colors"]),
            "source": repo.url(f"{BRAND_KITS}/sources/{slug}", "tree"),
            "original": https(kit.get("websiteUrl")),
            "note": "样式参考。品牌素材和字体沿用各自来源与许可。",
        })
    return resources


def filter_resources(candidates):
    # 编辑选择只保留排除 ID，不保留被移除的条目副本；刷新上游不会重新引入。
    excluded_ids = set(json.loads(EXCLUDED_IDS.read_text(encoding="utf-8")))
    return [entry for entry in candidates if entry["id"] not in excluded_ids]


def build(repo):
    candidates = native_templates(repo) + catalog_resources(repo) + library_recipes(repo) + design_resources(repo)
    candidates = filter_resources(candidates)
    rank = {"local": 0, "editable": 1, "reference": 2, "recipe": 3, "design": 4}
    resources = sorted(candidates, key=lambda item: rank[item["kind"]])
    if len({item["id"] for item in resources}) != len(resources):
        raise ValueError("Duplicate local resource IDs")
    encoded = json.dumps({"commit": repo.commit, "resources": [
        {key: value for key, value in item.items() if value is not None and value != ""}
        for item in resources
    ]}, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    write_asset("catalog.json", encoded + b"\n")
    write_asset("LICENSE-openmotion.txt", repo.git("show", repo.commit + ":LICENSE"))
    print(json.dumps({"commit": repo.commit, "entries": len(resources), "bytes": len(encoded),
                      "kinds": {kind: sum(item["kind"] == kind for item in resources) for kind in rank}}))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python scripts/sync-openmotion-resources.py OPENMOTION_CHECKOUT COMMIT")
    build(Repository(Path(sys.argv[1]).resolve(strict=True), sys.argv[2]))
