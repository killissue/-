import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve,relative,sep} from "node:path";
import {collectBoundaryEdges, collectCycles, forbiddenEdges} from "./architecture-boundaries";

const root=resolve(import.meta.dir,"..");
const baseline=JSON.parse(readFileSync(resolve(root,"tests/fixtures/architecture-baseline.json"),"utf8")) as {
  forbidden:string[];
  cycles:string[];
};

test("shared modules do not import client, server or runtime implementations",()=>{
  const violations:string[]=[];
  const scanner=new Bun.Transpiler({loader:"ts"});
  const files=[...new Bun.Glob("shared/**/*.{ts,mjs,js}").scanSync({cwd:root})].filter(file=>!file.includes("/vendor/"));
  expect(files.length).toBeGreaterThan(0);
  for(const file of files){
    const source=resolve(root,file);
    if(file.endsWith(".d.ts"))continue;
    for(const {path} of scanner.scanImports(readFileSync(source,"utf8"))){
      if(!path.startsWith("."))continue;
      const target=relative(root,resolve(source,"..",path)).split(sep)[0]!;
      if(["client","server","runtime"].includes(target))violations.push(file+" -> "+path);
    }
  }
  expect(violations).toEqual([]);
});

test("cross-layer imports stay within the Stage 1 ratchet baseline",()=>{
  const current=forbiddenEdges(collectBoundaryEdges(root));
  const allowed=new Set(baseline.forbidden);
  const added=current.filter(edge=>!allowed.has(edge));
  expect(added).toEqual([]);
  expect(baseline.forbidden.length).toBeGreaterThan(0);
});

test("library imports stay within the Stage 2A ratchet baseline",()=>{
  const current=forbiddenEdges(collectBoundaryEdges(root)).filter(edge=>edge.includes(" -> library/")||edge.includes(" -> library"));
  const allowed=new Set(baseline.forbidden);
  expect(current.filter(edge=>!allowed.has(edge))).toEqual([]);
});

test("circular dependencies stay within the Stage 1 ratchet baseline",()=>{
  const current=collectCycles(root);
  const allowed=new Set(baseline.cycles);
  const added=current.filter(cycle=>!allowed.has(cycle));
  expect(added).toEqual([]);
});
