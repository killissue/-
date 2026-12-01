// node tools/build.mjs   bundles src/ into the files people load:
//   aura-clash.js           every control
//   <name>/<name>.js        one control each (any one works on its own)
// Edit src/, then run this. The bundles are committed so the repo works without a build step.
import { build } from 'esbuild';
import { readdirSync } from 'node:fs';

const names = readdirSync('src/controls').filter((f) => f.endsWith('.js')).map((f) => f.slice(0, -3));
const common = { bundle: true, format: 'esm', minify: true, legalComments: 'none', target: 'es2022', loader: { '.css': 'text' }, logLevel: 'warning' };
const banner = (what) => ({ js: `// Aura Clash UI · ${what} · MIT · https://github.com/finktheartist/aura-clash-ui\n// Built from src/ by tools/build.mjs. Edit src/, not this file.` });

await build({ ...common, entryPoints: ['src/all.js'], outfile: 'aura-clash.js', define: { __SOUNDS__: '"sounds/"' }, banner: banner('all twelve controls') });
for (const n of names) {
  await build({ ...common, entryPoints: [`src/controls/${n}.js`], outfile: `${n}/${n}.js`, define: { __SOUNDS__: '"../sounds/"' }, banner: banner(`<aura-${n}>`) });
}
console.log('built aura-clash.js and', names.length, 'controls:', names.join(' '));
