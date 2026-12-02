// 只兼容已退役的 ID；未知系统仍由原校验报错，不悄悄忽略拼写错误。
export const isRetiredDesignSystem = (id: string) => id === "material-3";
export const liveDesignSystemId = (id: string) => isRetiredDesignSystem(id) ? "" : id;
