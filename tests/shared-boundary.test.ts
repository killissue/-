import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve,relative,sep} from "node:path";

test("shared modules do not import client, server or runtime implementations",()=>{
  const root=resolve(import.meta.dir,"..");
  const violations:string[]=[];
  const scanner=new Bun.Transpiler({loader:"ts"});
  const files=[...new Bun.Glob("shared/**/*.{ts,mjs,js}").scanSync({cwd:root})];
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
