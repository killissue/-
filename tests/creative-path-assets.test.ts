import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { readCreativePathAsset } from "../server/src/creative-path-assets";

const root = resolve(import.meta.dir, "..");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const wav = Buffer.concat([Buffer.from("524946462800000057415645666d74201000000001000100401f0000803e0000020010006461746104000000", "hex"),Buffer.alloc(4)]);

async function unusedPort(): Promise<number> {
  const listener = createServer();
  await new Promise<void>((done, fail) => listener.once("error",fail).listen(0,"127.0.0.1",done));
  const info = listener.address();
  await new Promise<void>((done, fail) => listener.close(error => error ? fail(error) : done()));
  if (!info || typeof info === "string") throw new Error("Missing test port");
  return info.port;
}

test("推理板素材的本机 HTTP 上载、持久化和区间读取", async () => {
  const data = await mkdtemp(resolve(tmpdir(),"forma-path-assets-test-"));
  const port = await unusedPort();
  const base = `http://127.0.0.1:${port}`;
  const app = Bun.spawn([process.execPath, "runtime/server.ts"], { cwd:root,
    env:{ ...process.env, DIRECTOR_PORT:String(port), DIRECTOR_DATA_DIR:data }, stdout:"ignore", stderr:"inherit" });
  const url = base+"/api/creative-path-assets";
  let token = "";
  function upload(name:string, blob:Blob, headers:Record<string,string>={Origin:base}) {
    const form=new FormData();
    form.append("file",blob,name);
    return fetch(url,{method:"POST",headers:{...(token?{Authorization:`Bearer ${token}`}:{}),...headers},body:form});
  }
  try {
    let ready=false;
    for(let attempt=0;attempt<100;attempt++) {
      if(app.exitCode!==null) break;
      const result=await fetch(base+"/api/health",{signal:AbortSignal.timeout(300)}).then(res=>res.json()).catch(()=>null);
      if(result?.pid===app.pid){ready=true;break;}
      await Bun.sleep(60);
    }
    expect(ready).toBe(true);
    token = (await readFile(resolve(data,"control-token"),"utf8")).trim();
    expect(token.length).toBeGreaterThan(20);

    const photo = new Blob([new Uint8Array(png)],{type:"text/html"}); // Never trust the browser-supplied MIME.
    expect(await fetch(url,{method:"POST",headers:{Origin:base},body:(()=>{const form=new FormData();form.append("file",photo,"图.png");return form;})()}).then(r=>r.status)).toBe(401);
    expect(await upload("图.png",photo,{Origin:"https://example.test"}).then(r=>r.status)).toBe(403);
    expect(await upload("图.png",photo,{}).then(r=>r.status)).toBe(403);
    const results=await Promise.all([upload("原图.png",photo),upload("另一个名字.png",photo)]);
    expect(results.map(r=>r.status)).toEqual([200,200]);
    const [a,b]=await Promise.all(results.map(r=>r.json().then(result=>result.data)));
    expect(a).toEqual({id:createHash("sha256").update(png).digest("hex"),name:"原图.png",mime:"image/png",size:png.length});
    expect(b).toEqual({...a,name:"另一个名字.png"});
    expect(await readCreativePathAsset(data,a.id)).toMatchObject({id:a.id,mime:a.mime,size:a.size});

    const image=await fetch(`${url}/${a.id}`);
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(Buffer.from(await image.arrayBuffer())).toEqual(png);
    expect(await fetch(`${url}/${a.id}`,{headers:{"Sec-Fetch-Site":"cross-site"}}).then(r=>r.status)).toBe(403);
    expect(await fetch(`${url}/${a.id}?download=1`,{method:"HEAD"}).then(r=>r.headers.get("content-disposition"))).toMatch(/^attachment; filename\*=UTF-8''/);

    const text = new Blob(["材料记录\n第二页是线索"],{type:"text/plain"});
    const document=await upload("材料记录.md",text).then(r=>r.json().then(out=>out.data));
    const read=await fetch(`${url}/${document.id}`);
    expect(read.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(read.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(await read.text()).toBe(await text.text());

    const audio = await upload("取样.wav",new Blob([new Uint8Array(wav)])).then(r=>r.json().then(out=>out.data));
    const sample = await fetch(`${url}/${audio.id}`,{headers:{Range:"bytes=8-15"}});
    expect(sample.status).toBe(206);
    expect(sample.headers.get("content-type")).toBe("audio/wav");
    expect(sample.headers.get("content-range")).toBe(`bytes 8-15/${wav.length}`);
    expect(Buffer.from(await sample.arrayBuffer())).toEqual(wav.subarray(8,16));
    expect(await fetch(`${url}/${audio.id}`,{headers:{Range:"bytes=9999-"}}).then(r=>r.status)).toBe(416);

    const markup = new Blob(["<svg><script>alert(1)</script></svg>"],{type:"image/svg+xml"});
    expect(await upload("图.svg",markup).then(r=>r.status)).toBe(415);
    expect(await upload("伪装.png",markup).then(r=>r.status)).toBe(415);
    expect(await fetch(url+"/"+"0".repeat(64)).then(r=>r.status)).toBe(404);
    expect(await fetch(url+"/%2e%2e%2fruntime%2fserver.ts").then(r=>r.status)).toBe(404);
    expect(await readCreativePathAsset(data,"../../server.json")).toBeNull();
    if(process.platform!=="win32"){
      const located=await readCreativePathAsset(data,a.id);
      const outside=resolve(data,"outside");
      await writeFile(outside,png);
      await rm(located!.path);
      await symlink(outside,located!.path);
      expect(await fetch(`${url}/${a.id}`).then(r=>r.status)).toBe(404);
    }
  } finally {
    app.kill();
    await app.exited;
    await rm(data,{recursive:true,force:true});
  }
},30000);
