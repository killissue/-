import { test } from "node:test";
import assert from "node:assert/strict";
import { labels, marker, stages, moveStage, moduleLines, reorder, roleOf, routeIssues, type Role } from "../client/src/modules/design-systems/techRecords.ts";

function row(id: string, role: Role, status = "candidate") {
  return { id, name: id, tags: [marker, labels[role]], status };
}
const rows = [row("m", "main"), row("a", "branch"), row("b", "branch"), row("x","branch","deprecated")];
test("普通配方与混合标签不进入技术登记", () => {
  assert.equal(roleOf({...rows[0]!, tags: [labels.main]}), undefined);
  assert.equal(roleOf({...rows[0]!, tags: [marker,labels.main,labels.route]}), undefined);
});
test("单独主栈和主栈带两个分支均有效，按编号引用可改名", () => {
  assert.deepEqual(routeIssues(["m"], rows), []);
  assert.deepEqual(routeIssues(["m","b","a"], rows.map(r => ({...r,name:"已改名"}))), []);
});
test("拒绝缺主栈、失效、重复、错误类型、过量引用", () => {
  for (const ids of [[],["a"],["m","m"],["m","x"],["m","gone"],["m","a","a"]])
    assert.ok(routeIssues(ids, rows).length);
  const many = Array.from({length:40},(_,i) => row("b"+i,"branch"));
  assert.equal(routeIssues(["m",...many.map(r=>r.id)],[...rows,...many]).length,1);
});
test("分支排序保留主栈及原始次序快照", () => {
  const ids = ["m","a","b"];
  assert.deepEqual(reorder(ids,2,-1), ["m","b","a"]);
  assert.deepEqual(reorder(ids,1,-1), ids);
  assert.deepEqual(reorder(ids,2,1), ids);
  assert.deepEqual(ids, ["m","a","b"]);
});
test("模块清单兼容多行、手动参数及版本", () => {
  assert.deepEqual(moduleLines(" A@1\r\nA@1\n\n120 BPM\nA@2"), ["A@1","120 BPM","A@2"]);
});
test("跨主栈路线整组排序并保留挂接关系", () => {
 const all = [...rows,row("n","main"),{...row("p","branch"),parents:["n"]}];
 const ids=["m","a","n","p"];
 assert.deepEqual(routeIssues(ids,all),[]);
 assert.deepEqual(moveStage(stages(ids,all),1,-1),["n","p","m","a"]);
 assert.ok(routeIssues(["m","p"],all).length);
});
test("未归属旧分支需补登记，共用分支可归属多个主栈", () => {
 const all = [...rows,row("n","main"),{...row("p","branch"),parents:["m","n"]},{...row("o","branch"),parents:[]}];
 assert.ok(routeIssues(["m","o"],all).length);
 for(const id of ["m","n"]) assert.deepEqual(routeIssues([id,"p"],all),[]);
});
