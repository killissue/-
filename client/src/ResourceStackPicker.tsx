import { useQuery } from "@tanstack/react-query";
import type { MotionResource } from "../../shared/design-resources.mjs";
import { api } from "./api";
import { labels, marker, roleOf } from "./modules/design-systems/techRecords";

type Stack = NonNullable<MotionResource["user_stacks"]>[number];
const key = (s: Stack) => s.system_id + ":" + s.id;

async function availableStacks() {
  const result: Stack[] = [];
  let offset = 0;
  for (;;) {
    const page = await api.listDesignUnits({kind:"recipe",resource_kind:null,query:marker,offset,limit:200});
    for (const row of page.units) {
      const role = roleOf(row);
      if (row.origin !== "manifest" || row.status === "deprecated" || (role !== "main" && role !== "branch")) continue;
      result.push({system_id:row.system_id,id:row.id,name:row.name,version:row.version,role});
    }
    offset += page.units.length;
    if (!page.units.length || offset >= page.total) return result;
  }
}

export function ResourceStackPicker({value,onChange,disabled}: {
  value: Stack[]; onChange: (next: Stack[]) => void; disabled: boolean;
}) {
  const list = useQuery({queryKey:["design-units","resource-stack-picker"],queryFn:availableStacks});
  const options = list.data ?? [];
  const selected = new Set(value.map(key));
  return <div style={{gridColumn:"1 / -1",display:"flex",alignItems:"center",flexWrap:"wrap",gap:6}}>
    <span>技术栈</span>
    <select aria-label="技术栈" style={{width:"auto",maxWidth:"100%"}} value=""
      disabled={disabled || value.length >= 40}
      onChange={event => {
        const item = options.find(s => key(s) === event.target.value);
        if (item && !selected.has(key(item))) onChange([...value,item]);
      }}>
      <option value="">{value.length ? "＋ 添加" : "AI 自动选择"}</option>
      {(["main","branch"] as const).map(role => {
        const items = options.filter(s => s.role === role && !selected.has(key(s)));
        return items.length ? <optgroup key={role} label={labels[role]}>
          {items.map(s => <option value={key(s)} key={key(s)}>{s.name} · {s.system_id}</option>)}
        </optgroup> : null;
      })}
      {list.isPending && <option disabled>读取中…</option>}
      {list.isSuccess && !options.length && <option disabled>请先在设计系统登记技术栈</option>}
    </select>
    {value.map(s => {
      const current = options.find(item => key(item) === key(s));
      const warning = list.isSuccess && (!current || current.role !== s.role || current.version !== s.version);
      return <button type="button" className="app-button" key={key(s)} disabled={disabled}
        title={labels[s.role]+" · "+s.system_id+" · "+s.version} aria-label={"移除 "+s.name}
        onClick={() => onChange(value.filter(item => key(item) !== key(s)))}>
        {s.name}{warning && "（待核对）"} ×
      </button>;
    })}
    {list.isError && <button className="app-button" type="button" onClick={() => void list.refetch()}>重新加载技术栈</button>}
  </div>;
}
