# Forma · Manim declarative scene adapter (V1)

An optional, local-only adapter to tested Manim Community **0.22.1** (Cairo). The runtime is separate from Forma; installation is never performed by the CLI. Install the matching community version/in a dedicated Python environment, Cairo/Pango, Noto Sans CJK SC and FFmpeg/FFprobe. See [Manim's official installation guide](https://docs.manim.community/en/stable/installation.html). No LaTeX is required. Windows and the user's installed environment remain to be checked; the isolated Linux sample is verified. `FORMA_MANIM_BIN` may point to the actual executable's absolute path; otherwise only absolute PATH directories are searched. The exact version is required. The existing `DIRECTOR_FFMPEG`/`DIRECTOR_FFPROBE` settings work for media verification.

```sh
node integrations/manim/cli.mjs probe
node integrations/manim/cli.mjs render --input integrations/manim/example-plan.json --output work/manim-sample
```

Probe outputs JSON (`ready`, `version`, `executable`, and each media dependency); ready only represents tool/version availability, not a successful actual render or verification of fonts and graphics dependencies. `render` requires an existing parent and an unoccupied output directory; writes one normalized `plan.json`, true Manim output `scene.mp4` and `final.png`, logs, and `evidence.json` only after validation with FFprobe and full FFmpeg decode. A failed render is never represented as a success receipt; logs may remain. No existing project files or old output directories are overwritten. `_video`/`_still` hold Manim working files.

## Plan

- `schema` must be `forma-manim-scene/v1`; one 2D scene; `quality=preview` (854×480, 15fps) or `standard` (1280×720, 30fps). `title` and `axes.xRange/yRange` required. Optional plain, single-line caption text, opaque `#RRGGBB` theme colors, `axes.show`, `axes.equalScale` (defaults true), axis labels; ranges ascend with span 0.5~100.
- `objects` is an ordered array, 1~24. `introFrames`, `revealFrames`, `holdFrames`, `finalHoldFrames` are authored integer frames. Whole plan at most 30s. Final hold ≥2 frames. Each object appears or is drawn in order. Coordinates must be within the chosen ranges. `axes.equalScale=false` uses independent coordinate-axis scaling: a coordinate-circle may then appear elliptical, not a wrong circle equation.
- `kind`: polynomial (`coefficients` constant-first, degree ≤4, `domain` increasing; 257 fixed samples), polyline (`points`), segment (`from`, `to`, optional `dashed`), polygon (`points`, `fillOpacity`), circle (`center`, `radius`, `fillOpacity`), point (`at`), label (`at`, `text`, `fontSize`). All accept `color` and per-object timing. No hidden animation inference or mathematical validation of author-provided labels; polygon vertices cannot imply zero area or repeat adjacent vertices.
- Strict keys, 64 KiB cap, no arbitrary functions, LaTeX, raw Python, commands, URLs, local assets, markup, or user Python module paths. JSON never becomes source code; a fixed trusted `scene.py` reads validated/re-serialized data. The child process does not invoke a shell. This is not a full general-purpose Manim language or GUI plugin.

The format exposes a single typed capability `ext:math-animation` with `manim-scene-plan` input and real MP4/PNG outputs. Manual registration is honest because optional external installation and actual project invocation still need to be available. `reference-evidence.json` records a specific tested sample; it does not imply the user's local environment was installed, and is not a binary artifact submission.
