import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const directory = fileURLToPath(new URL("../../integrations/remotion/", import.meta.url));
const modules = join(directory, "node_modules");
const coreModules = fileURLToPath(new URL("../../node_modules", import.meta.url));
const requireFromIntegration = createRequire(join(directory, "package.json"));
const rendererManifest = join(modules, "@remotion", "renderer", "package.json");

export function loadRemotion() {
  if (!["@remotion/bundler", "@remotion/renderer", "remotion", "react", "react-dom"]
    .every(name => existsSync(join(modules, name, "package.json")))) {
    throw new Error("缺少正式导出的 Remotion 依赖。请运行 ./scripts/dependencies.ps1 -Install -Scope Render");
  }
  return {
    bundler: requireFromIntegration("@remotion/bundler"),
    renderer: requireFromIntegration("@remotion/renderer"),
    version: JSON.parse(readFileSync(rendererManifest, "utf8")).version,
  };
}

export function remotionWebpack(config) {
  const resolver = config.resolve ?? (config.resolve = {});
  resolver.modules = [modules, coreModules, ...(resolver.modules ?? ["node_modules"])];
  // Use one copy even if the composition lives next to a separate npm installation.
  resolver.alias = { ...resolver.alias, remotion: join(modules, "remotion"),
    react: join(modules, "react"), "react-dom": join(modules, "react-dom") };
  return config;
}
