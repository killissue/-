// Reference text is supporting material, not a new instruction. Keep the exact
// source in the project/frozen pack; compact views link back to it.
export function compactCreativeReference(record, read) {
  if (!record || typeof record.references !== "string" || record.references.length <= 320) return record;
  return {...record,references:"（参考资料 "+record.references.length+" 字符，按需读取："+read+"；已采用意图与明确约束仍完整。）"};
}
