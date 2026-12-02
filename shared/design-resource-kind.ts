import { z } from "zod";
import { resourceKinds } from "./design-resources.mjs";

// 目录已有的 kind 是真源；设计系统不另定义一份分类。
export const designResourceKindSchema = z.enum(Object.keys(resourceKinds) as (keyof typeof resourceKinds)[]);
