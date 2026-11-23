import { z } from "zod";

// 批注分类标签（审查池 V0.2）：问题指纹或优势特征，如 edge_aliasing、press-feedback。批注原文与画面定位不变。
export const annotationTagSchema = z.string().trim().regex(/^[a-z0-9][a-z0-9_.-]{0,59}$/, "标签只能使用小写字母、数字、点、下划线和连字符，以字母或数字开头，最长 60 个字符");
export const annotationTagListSchema = z.array(annotationTagSchema).max(20);
export const annotationTagBackupSchema = z.object({
  annotation_id: z.number().int().positive(),
  tags: annotationTagListSchema,
  updated_at: z.string(),
});
