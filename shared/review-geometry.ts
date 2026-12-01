import { z } from "zod";

export const maxReviewStrokePoints = 160;
const coordinate = z.number().min(0).max(1);
const reviewPointSchema = z.object({ x: coordinate, y: coordinate });

export const reviewGeometrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("stroke"),
    points: z.array(reviewPointSchema).min(2).max(maxReviewStrokePoints),
  }).refine(({ points }) => points.some(point => point.x !== points[0]!.x || point.y !== points[0]!.y),
    "划线至少需要两个不同位置"),
  z.object({
    kind: z.literal("rectangle"),
    left: coordinate, top: coordinate, right: coordinate, bottom: coordinate,
  }).refine(({ left, top, right, bottom }) => right > left && bottom > top, "选区须有宽度和高度"),
]);

export type ReviewGeometry = z.infer<typeof reviewGeometrySchema>;
export type ReviewPoint = z.infer<typeof reviewPointSchema>;
