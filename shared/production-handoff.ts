import {z} from "zod";

export const categories=["required","intent","reference"] as const;
export const categoryLabels={required:"必须验收",intent:"创作意图",reference:"参考资料"};
const category=z.enum(categories);
export type Category=z.infer<typeof category>;
export const deliveryItem=z.strictObject({
  id:z.string(),title:z.string(),text:z.string(),category,
  source:z.enum(["goal","card","node","constraint","intent"]),
  check:z.string().min(1).max(200),
});
export type DeliveryItem=z.infer<typeof deliveryItem>;
export const productionHandoff=z.strictObject({
  version:z.string(),items:z.array(deliveryItem),
  confirmed_revision:z.number().optional(),awaiting_confirmation:z.boolean(),
});
export type ProductionHandoff=z.infer<typeof productionHandoff>;
export const deliverySelection=z.strictObject({
  version:z.string(),choices:z.array(z.strictObject({id:z.string(),category})).max(100),
});
export const deliverySummary=z.strictObject({
  confirmed:z.number(),required:z.number(),intent:z.number(),reference:z.number(),read:z.string(),
});
export function frozenDelivery(pack:Record<string,unknown>|null|undefined){
  const value=productionHandoff.safeParse(pack?.production_handoff).data;
  if(!value)return {};
  const count=(k:Category)=>value.items.filter(i=>i.category===k).length;
  return {delivery:{confirmed:value.items.filter(i=>i.source==="node").length,
    required:count("required"),intent:count("intent"),reference:count("reference"),
    read:"用 getDeliveryBoard 传 project_id 和 run_id 读取冻结正文和本批证据。必验项须逐条核对，意图可调整，资料仅供参考。"}};
}
