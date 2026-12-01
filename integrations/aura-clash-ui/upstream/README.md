# Aura Clash UI

Twelve ordinary web controls with fighting-game effects. At rest they are a button, a slider, a checkbox. Use one and it fights back: a held button blows out an impact frame, a slider becomes two energy beams pushing against each other, a progress bar powers up through three levels to an overdrive aura, and a notification lands like a super-move cut-in.

Every effect is drawn live in code. WebGL2 shaders do the auras, flames and beams; Canvas2D does the sakuga work (stepped lightning, crescent slashes, crystal shatter, tumbling debris cubes); the katakana sound effects (ドゴォン!, バチバチッ!, ザンッ!) are inked SVG; and there are 30 sampled sound effects, with a synthesized fallback when they're missing. No images, no video, no dependencies. MIT licensed.

**Live:** https://aura-clash-ui.vercel.app

## The twelve

| | element | what happens |
|---|---|---|
| [Button](button/) | `<aura-button>` | Hold it and pressure rings close in; let go for a two-frame black-and-white impact, a ki flare, debris cubes and ドゴォン!. |
| [Slider](slider/) | `<aura-slider>` | Two beams clash in the middle. Drag and one side overpowers the other; at either end the losing beam breaks. |
| [Progress](meter/) | `<aura-meter>` | Powers up through LV.1, LV.2 and LV.3 MAX, with cracks, ribbons, a lightning storm and shockwaves. |
| [Checkboxes](checkbox/) | `<aura-checkbox>` | Three rows: a perfect parry, a guard that shatters into crystal, and a three-hit chain that clears with a banner. |
| [Toggle](toggle/) | `<aura-toggle>` | Flash-steps on, leaving afterimages and a sonic boom, and locks into overdrive. Off snuffs it in smoke. |
| [Tabs](tabs/) | `<aura-tabs>` | A curved energy slash flies to the new tab, which burns with a flame, volt or void aura. |
| [Text input](input/) | `<aura-input>` | Focus lights a ki aura and lifts pebbles; keys throw sparks and count a combo; Enter lands a finisher. |
| [Radio group](radio/) | `<aura-radio>` | Twin homing bolts spiral into the picked dot and burst in its element's colour. |
| [Hold to confirm](hold/) | `<aura-hold>` | A rune seal draws itself as you hold, gravity implodes, and at 100% it detonates into a crater. |
| [Notification](toast/) | `<aura-toast>` | The area dims, an eye-glint cut-in slams across, and the message lands burning. Close it and it's sliced in half. |
| [File dropzone](dropzone/) | `<aura-dropzone>` | Pentagon glyphs light around a file you drag in; drop it and lasers lock on and forge it into a crystal. |
| [Copy button](copy/) | `<aura-copy>` | Lightning grounds under the bar on hover; a click cleaves across it and copies the text. |

## Try them

Live gallery: https://aura-clash-ui.vercel.app/gallery/

Or run it yourself:

```sh
python3 -m http.server 8000     # from this folder
# open http://localhost:8000/
```

## Use one

Each control is one ES module that defines its element. Copy the file into your project (or install it with the shadcn CLI, which puts it in `public/aura-clash-ui/`):

```sh
npx shadcn add finktheartist/aura-clash-ui/button
npx shadcn add finktheartist/aura-clash-ui/sounds     # optional: the sampled sound effects
```

Then load it and use the element:

```html
<script type="module" src="button/button.js"></script>
<aura-button label="Deploy"></aura-button>

<script type="module" src="slider/slider.js"></script>
<aura-slider value="50"></aura-slider>
```

Or load all twelve from one file:

```html
<script type="module" src="aura-clash.js"></script>
```

They behave like the controls they are. `<aura-slider>` has `.value` and fires `change`; `<aura-checkbox>` has `.checked`; `<aura-tabs>` has `.selected`; `<aura-input>` fires `aura-submit` on Enter; `<aura-hold>` fires `aura-confirm`; `<aura-dropzone>` opens a file picker and fires `aura-files`; `<aura-copy>` fires `aura-copy`. Each folder's README lists the attributes, properties and events.

Any mix of files works on one page. Each carries the whole runtime; the first one loaded sets `window.AuraClash` and the rest use it, so they share one theme, one element and one sound engine.

## Theme, motion, element, sound

These are page-wide, so every control on the page changes together.

```js
AuraClash.setTheme('dark');          // 'paper' (default) or 'dark' (Midnight)
AuraClash.setMotion('twos');         // 'smooth' (default) or 'twos': every effect steps at 12 fps, like hand-drawn animation
AuraClash.setElement('thunder');     // 'arcane' (violet, default), 'thunder' (cyan and gold) or 'solar' (crimson)
AuraClash.muted = true;
AuraClash.sounds('/assets/sounds/'); // where your copy of the sounds folder is (default: next to the script)
AuraClash.field(true);               // a WebGL glass backdrop behind the whole page, which the controls refract
AuraClash.on((state) => { ... });    // hear about any of these changing
```

To start in a theme before any script runs, set it on the page: `<html data-aura-theme="dark" data-aura-motion="twos" data-aura-element="solar">`.

## Things to know

- **The effects spill.** They reach up to about 200 pixels past each control, on purpose. A parent with `overflow: hidden` cuts them off. So they never make the page scroll sideways, the runtime sets `overflow-x: clip` on `<html>` and `<body>` at zero specificity; your own rule for either wins.
- **They're heavy, in the good way.** Each control file is about 210 KB minified (aura-clash.js is 460 KB), mostly shaders. A page of a dozen controls runs fine; a page of a hundred won't.
- **The `demo` attribute** adds each control's preset buttons (the gallery uses it), and `status` shows the line of commentary under it. `featured` gives the bigger, calmer idle the original showcase used for single controls.
- **Checked in Chrome** with real mouse and key events (`node tools/test.mjs`). Not yet tried in Safari or Firefox, or with a screen reader.

## How it's built

`src/` is the source: `src/engine/` holds the shared effect engines (the WebGL2 aura shader, the Canvas2D sakuga engine, the dropzone and copy-bar shaders, the glass field, the lettering and the sound engine), `src/controls/` has one file per control, `src/runtime.js` gives each control a shadow root and its effect layers, and `src/styles.css` is the one stylesheet every control shares. `node tools/build.mjs` bundles them with esbuild into the files above, which are committed so the repo works without a build step.

```sh
npm install
npm run build      # src/ → aura-clash.js and <name>/<name>.js
node tools/docs.mjs   # the demo pages, READMEs, registry.json and llms.txt
npm test           # real mouse and key events against every control (serve the folder on :8231 first)
```

The set started as one showcase page built with Gemini, then was taken apart into these twelve elements.

## Thanks

Some of the shader and effect techniques were learned from these open-source projects: [CJT-Jackton/URP-Anime-Crystal-Shader](https://github.com/CJT-Jackton/URP-Anime-Crystal-Shader), [MirzaBeig/Anime-Speed-Lines](https://github.com/MirzaBeig/Anime-Speed-Lines), [GarrettGunnell/Post-Processing](https://github.com/GarrettGunnell/Post-Processing), [IRCSS/Stylized-Sword-Aura](https://github.com/IRCSS/Stylized-Sword-Aura), [GDQuest/godot-shaders](https://github.com/gdquest-demos/godot-shaders) and [AvatarCastingAbilitiesThreeJS](https://github.com/achrefelouafi/AvatarCastingAbilitiesThreeJS).

Sound effects were generated with ElevenLabs.

## License

MIT. Made by [Justin Finkelman](https://finktheartist.tech).
