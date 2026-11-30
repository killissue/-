// 收藏只改变候选呈现顺序，不能代替匹配、选用、执行或使用证据。
// 相同优先级保留既有排序；相同使用次数保留检索或目录顺序。
/**
 * @template T
 * @param {readonly T[]} items
 * @param {(item: T) => boolean} favorite
 * @param {(a: T, b: T) => number} [compare]
 */
export function favoriteFirst(items, favorite, compare = () => 0) {
  return [...items].sort((a, b) => Number(favorite(b)) - Number(favorite(a)) || compare(a, b));
}
