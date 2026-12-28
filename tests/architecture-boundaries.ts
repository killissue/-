import { readFileSync } from "node:fs";
import { relative, resolve, sep } from "node:path";

export const BOUNDARY_ROOTS = ["client", "server", "runtime", "shared", "scripts", "examples"] as const;
export const BOUNDARY_DEST_ROOTS = [...BOUNDARY_ROOTS, "library"] as const;
export type BoundaryRoot = typeof BOUNDARY_ROOTS[number];
export type BoundaryDestRoot = typeof BOUNDARY_DEST_ROOTS[number];

export type BoundaryEdge = {
  from: string;
  to: string;
  fromRoot: BoundaryRoot;
  toRoot: BoundaryDestRoot;
  typeOnly: boolean;
};

const SCAN = "{client,server,runtime,shared,scripts,examples}/**/*.{ts,tsx,js,mjs}";
const IMPORT_SPEC = /(?:import|export)\s+(type\s+)?(?:[^'"\n]+from\s+)?["']([^"']+)["']/g;
const DYNAMIC_IMPORT = /import\s*\(\s*["']([^"']+)["']\s*\)/g;

function rootOf(path: string): BoundaryRoot | undefined {
  const root = path.split(/[\\/]/)[0];
  return (BOUNDARY_ROOTS as readonly string[]).includes(root ?? "") ? root as BoundaryRoot : undefined;
}

function destRootOf(path: string): BoundaryDestRoot | undefined {
  const root = path.split(/[\\/]/)[0];
  return (BOUNDARY_DEST_ROOTS as readonly string[]).includes(root ?? "") ? root as BoundaryDestRoot : undefined;
}

function resolveImport(fromFile: string, specifier: string, repoRoot: string): string | undefined {
  if (!specifier.startsWith(".")) return;
  const resolved = resolve(repoRoot, fromFile, "..", specifier);
  return relative(repoRoot, resolved).split(sep).join("/");
}

type ImportRef = { path: string; typeOnly: boolean };

function collectImports(source: string, scanner: Bun.Transpiler): ImportRef[] {
  const runtime = new Set<string>();
  try {
    for (const { path } of scanner.scanImports(source)) runtime.add(path);
  } catch { /* type-only and TSX files still participate through the source scan */ }
  const found = new Map<string, boolean>();
  for (const match of source.matchAll(IMPORT_SPEC)) {
    const specifier = match[2]!;
    const typeOnly = Boolean(match[1]) || (!runtime.has(specifier) && /^\s*(?:import|export)\s+type\b/.test(match[0]));
    const previous = found.get(specifier);
    found.set(specifier, previous === undefined ? typeOnly : previous && typeOnly);
  }
  for (const match of source.matchAll(DYNAMIC_IMPORT)) {
    found.set(match[1]!, false);
  }
  for (const specifier of runtime) {
    if (!found.has(specifier)) found.set(specifier, false);
  }
  return [...found.entries()].map(([path, typeOnly]) => ({ path, typeOnly }));
}

export function collectBoundaryEdges(repoRoot: string): BoundaryEdge[] {
  const scanner = new Bun.Transpiler({ loader: "ts" });
  const files = [...new Bun.Glob(SCAN).scanSync({ cwd: repoRoot })].filter(file => !file.includes("/dist/") && !file.includes("/node_modules/") && !file.includes("/vendor/")).sort();
  const edges: BoundaryEdge[] = [];
  for (const file of files) {
    if (file.endsWith(".d.ts")) continue;
    const fromRoot = rootOf(file);
    if (!fromRoot) continue;
    const source = readFileSync(resolve(repoRoot, file), "utf8");
    for (const { path, typeOnly } of collectImports(source, scanner)) {
      const target = resolveImport(file, path, repoRoot);
      if (!target) continue;
      const toRoot = destRootOf(target);
      if (!toRoot || toRoot === fromRoot) continue;
      edges.push({ from: file, to: target, fromRoot, toRoot, typeOnly });
    }
  }
  return edges;
}

export function forbiddenEdges(edges: BoundaryEdge[]): string[] {
  const found = new Set<string>();
  for (const edge of edges) {
    if (edge.typeOnly) continue;
    const key = `${edge.from} -> ${edge.to}`;
    if (edge.fromRoot === "server" && edge.toRoot === "client") found.add(key);
    if (edge.fromRoot === "client" && (edge.toRoot === "runtime" || edge.toRoot === "examples" || edge.toRoot === "server")) found.add(key);
    if ((edge.fromRoot === "server" || edge.fromRoot === "runtime") && edge.toRoot === "scripts") found.add(key);
    if (edge.toRoot === "library") found.add(key);
  }
  return [...found].sort();
}

export function collectCycles(repoRoot: string): string[] {
  const scanner = new Bun.Transpiler({ loader: "ts" });
  const files = [...new Bun.Glob("{client,server,runtime,shared}/**/*.{ts,tsx,js,mjs}").scanSync({ cwd: repoRoot })]
    .filter(file => !file.includes("/dist/") && !file.includes("/node_modules/") && !file.includes("/vendor/"));
  const graph = new Map<string, string[]>();
  const known = new Set(files);
  for (const file of files) {
    if (file.endsWith(".d.ts")) continue;
    const source = readFileSync(resolve(repoRoot, file), "utf8");
    const next: string[] = [];
    for (const { path } of collectImports(source, scanner)) {
      const target = resolveImport(file, path, repoRoot);
      if (!target) continue;
      const candidates = [target, `${target}.ts`, `${target}.tsx`, `${target}.mjs`, `${target}.js`, `${target}/index.ts`];
      const hit = candidates.find(candidate => known.has(candidate));
      if (hit) next.push(hit);
    }
    graph.set(file, next);
  }
  const cycles = new Set<string>();
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const walk = (node: string) => {
    if (visited.has(node)) return;
    visiting.add(node);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      if (visiting.has(next)) {
        const start = stack.indexOf(next);
        const cycle = stack.slice(start).concat(next);
        if (cycle.length > 2) cycles.add(cycle.join(" -> "));
      } else walk(next);
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  };
  for (const file of [...graph.keys()].sort()) walk(file);
  return [...cycles].sort();
}
