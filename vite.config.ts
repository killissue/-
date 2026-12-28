import { fileURLToPath } from "node:url";
import { defineConfig, normalizePath } from "vite";
import tailwindcss from "@tailwindcss/vite";
import basicElementMotion from "./shared/basic-element-motion-default.json";

const gsapAsset = normalizePath(fileURLToPath(new URL(`./${basicElementMotion.asset}`, import.meta.url)));

export default defineConfig({
  root: "client",
  plugins: [tailwindcss(), {
    name: "director-gsap-commonjs",
    enforce: "pre",
    transform(code, id) {
      if (id !== gsapAsset) return;
      // Preserve the vendor file and select its CommonJS branch in the browser bundle.
      return `const exports = {}; const module = { exports };\n${code}\nexport default module.exports;`;
    },
  }],
  build: {
    outDir: "dist", emptyOutDir: true, target: "es2022",
    rollupOptions: { input: {
      main: fileURLToPath(new URL("./client/index.html", import.meta.url)),
      storyStill: fileURLToPath(new URL("./client/story-still.html", import.meta.url)),
    }, output: { manualChunks(id) {
      if (id.includes("node_modules/three") || id.includes("node_modules/@react-three") || id.includes("node_modules/three.quarks") || id.includes("node_modules/postprocessing")) return "three";
      if (id.includes("node_modules/pixi.js") || id.includes("node_modules/@pixi")) return "pixi";
      if (id.includes("node_modules/@zip.js")) return "zip";
    } } },
  },
});
