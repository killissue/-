// Authoring schema and defaults: deliberately independent of StoryStage evaluation.
import {z} from "zod";
import {isLocalSoundFile} from "./design-resources.mjs";

export const renderQualitySchema=z.enum(["draft","balanced","final","auto"]);
export const renderDirectionSchema=z.strictObject({
 quality:renderQualitySchema,
 exposure:z.number().min(.45).max(2.2),saturation:z.number().min(0).max(1.8),
 contrast:z.number().min(.55).max(1.55),warmth:z.number().min(-.35).max(.35),
 bloom:z.number().min(0).max(.8),mist:z.number().min(0).max(1),
 rim:z.number().min(0).max(2),detail:z.number().min(0).max(1),vignette:z.number().min(0).max(.6),
 // Optional: absent/zero means no shader or reflection allocation.
 floor_reflection:z.number().min(0).max(.85).optional(),reflection_ripple:z.number().min(0).max(1).optional(),
 world_grain:z.number().min(0).max(1).optional(),slope_shadows:z.boolean().optional()
});
export type RenderDirection=z.infer<typeof renderDirectionSchema>;
export const DEFAULT_RENDER_DIRECTION:RenderDirection={quality:"balanced",exposure:1.16,saturation:1,contrast:1,warmth:0,bloom:0,mist:0,rim:0,detail:0,vignette:0};
// Independent reusable recorded sources. Pin immutable bytes and use only a local
// design-library sound pathname. No shell strings, external URLs or free paths.
const id=z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/i);
export const environmentSoundSchema=z.strictObject({
 id,asset:z.strictObject({ref:z.string().max(250).refine(isLocalSoundFile),sha256:z.string().regex(/^[a-f0-9]{64}$/),bytes:z.number().int().positive().max(20*1024*1024)}),
 gain:z.number().min(0).max(.8),link:z.enum(["constant","master","track"]),track_id:id.nullable().optional(),invert:z.boolean(),
 offset:z.number().min(0).max(120)
});
export type EnvironmentSound=z.infer<typeof environmentSoundSchema>;
export const environmentSoundDefault={gain:.32,link:"constant" as const,invert:false,offset:0};
