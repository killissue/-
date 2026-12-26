---
name: flat-science-animation
description: Create vertical 9:16 Shorts in a flat vector Kurzgesagt-style animation (clean geometric shapes, two-tone shading, vibrant cosmic and biological palettes, animated labels and synthesized audio). 100% Claude, Python (Pillow + numpy) and ffmpeg, with no paid AI-video tools.
---

# Flat Kurzgesagt-style animation Shorts (2D vector)

This is the visual style of the biggest science and explainer channels on YouTube (like Kurzgesagt, with billions of views and tens of millions per video on average): science, space, biology or paradoxes explained with flat geometric illustration, vibrant color contrast on a dark cosmic background, two-tone split shading, and large, clear captions.

It works in any language, lands in under a second, and is generated 100% with Claude and Python, with no paid external AI-video tools.

## What you, Claude, have to do

1. Ask the user for the topic they want to explain (or suggest one: what happens if you fall into a black hole, how a virus is destroyed by your immune system, what would happen if the Earth stopped spinning, how a neutron star works, why we age).
2. Create or adapt a JSON in `templates/` following `templates/black-hole.json` or `templates/immune-system.json`:
   - `title`: a hook question or statement up top, in two short lines.
   - `top_label`: a discreet topic pill (e.g. `SPACE · PHYSICS`, `BIOLOGY · HUMAN BODY`).
   - `scene`: `black_hole` or `immune_system` (or add your own flat geometric draw function in `scripts/render.py`).
   - `duration`: total seconds (18 to 30 s is the sweet spot for retention and replays on Shorts).
   - `phases`: a list of steps with `start` (0.0 to 1.0), `subtitle`, `highlight` (a keyword in the accent color) and `badge` (a short on-screen label).
3. Run `bash scripts/check.sh` to verify Python, Pillow, numpy and ffmpeg.
4. Render the final Short:
   ```bash
   python3 scripts/render.py templates/black-hole.json output.mp4
   ```
   (You can add `--duration 4` for a quick 4-second test before the full render, or `--frame preview.jpg` to grab a single snapshot.)
5. Deliver a vertical **1080×1920** MP4, 30 fps, H.264 + AAC, ready for YouTube Shorts, Reels and TikTok, with a spacey/synthesized ambience and soft sound transitions.

## The flat-style keys that drive retention

- **Two-tone split shading:** instead of muddy gradients, split planets, cells and characters into a lit half and a darker half. It is the most recognizable signature of this style.
- **High-contrast palette on night blue:** background `#0b1026` with turquoise (`#38d9ff`), coral (`#ff4f79`), solar amber (`#ffb703`) and emerald green (`#2ec4b6`).
- **Rounded geometry with no heavy black outlines:** perfect circles, capsules, concentric rings and floating particles that give a sense of continuous life in every frame.
- **Short 5-to-8-word captions** with one keyword highlighted in turquoise or amber in the lower third.
