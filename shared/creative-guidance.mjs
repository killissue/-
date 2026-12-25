// The server supplies the original handoff; editable categories are not a source of authority.
/** @param {{category:string}} item */
export function mandatory(item) {
  return item.category === "required";
}

/** @param {{items: {category:string,check:string}[]} | undefined} plan */
export function requiredHandoff(plan) {
  return (plan?.items ?? []).filter(mandatory).map(item => item.check);
}

/** @param {{check_scope?:string,checks:string[]}} snapshot */
export function frozenChecks(snapshot) {
  return snapshot.check_scope === "run" ? snapshot.checks : [];
}

export const freedom = "在明确要求和授权范围内自主选择表达与工具。可独立构思、使用库外方案，按需参考经验，无须登记跳过或逐项确认。";
export const advice = "意图可调整，参考资料和复盘观察不计入验收。不得把推断的偏好、重复或静止提示直接登记为失败检查。";

/** A read-only view. No check result can be generated from observations here.
 * @param {{items?:Array<{category:string,check:string,source:string,id:string,title:string}>}} plan
 * @param {string[]} required
 * @param {boolean} review
 */
export function guidance(plan={},required=[],review=false) {
  const items=plan?.items??[];
  const checks=[...new Set(required)].map(check=>{
    const origins=items.filter(i=>mandatory(i)&&i.check===check).map(i=>({source:i.source,id:i.id}));
    return {check,origins:origins.length?origins:[{source:"snapshot",id:"checks"}]};
  });
  const optional=items.filter(i=>!mandatory(i)).map(i=>({
    id:i.id,source:i.source,kind:i.category,title:i.title
  }));
  return {
    ...(checks.length&&{required:checks}),
    ...(review&&{require_batch_review:true}),
    advisory:advice,
    ...(optional.length&&{suggestions:optional}),
    freedom
  };
}
