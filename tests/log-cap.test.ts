import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";

test("日志默认保留 1000 条，降低上限后保留最近的记录及设置动作", async () => {
  const app = await createApplication(resolve(import.meta.dir, ".."), testDir("log-cap"), false);
  const read = async () => (await app.call("listLogs", {})).data as {
    cap: number; total: number; logs: { id: number; action: string }[];
  };
  try {
    expect((await read()).cap).toBe(1000);
    app.db.insert(app.schema.opLogs).values(Array.from({length: 110}, (_, i) =>
      ({ module: "system", action: "纸片"+i }))).run();
    const page = async (before_id?: number) =>
      (await app.call("listLogs", {query:"纸片",limit:50,before_id})).data as
        {total:number;next_before_id?:number;logs:{action:string}[]};
    const first = await page();
    await app.call("setLogCap", { cap: 1000 });
    expect((await read()).total).toBeGreaterThan(100);
    app.db.insert(app.schema.opLogs).values({module:"system",action:"纸片110"}).run();
    const second = await page(first.next_before_id);
    const last = await page(second.next_before_id);
    expect(last.next_before_id).toBeUndefined();
    expect(last.total).toBe(111);
    expect([...first.logs,...second.logs,...last.logs].map(l=>l.action))
      .toEqual(Array.from({length:110},(_,i)=>"纸片"+(109-i)));
    await app.call("setLogCap", { cap: 2000 });
    expect((await read()).cap).toBe(2000);
    app.db.insert(app.schema.opLogs).values(Array.from({length: 105}, (_, i) =>
      ({ module: "system", action: String(i) }))).run();
    const latest = (await read()).logs.slice(0, 99).map(row => row.id);
    await app.call("setLogCap", { cap: 100 });
    const result = await read();
    expect(result.cap).toBe(100);
    expect(result.total).toBe(100);
    expect(result.logs[0]?.action).toBe("设置日志上限");
    expect(result.logs.slice(1).map(row => row.id)).toEqual(latest);
    await app.call("setLogCap", { cap: 10 });
    expect((await read()).cap).toBe(100);
  } finally {
    app.reader.raw.close();
    app.raw.close();
  }
});
