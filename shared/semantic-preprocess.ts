import {z} from "zod";
import {scriptRelationGraphInput} from "./script-relation-graph";
import {storyEventTrackInputSchema} from "./story-event-track";
import {preprocessSkills} from "./skill-kind";
export const preprocessStageSchema=z.enum(["graph","progression"]);
const id=z.number().int().positive();
export const preprocessBasisSchema=z.strictObject({
 project_id:id,version_id:id,script_version:id,design_revision:z.number().int().nonnegative(),
 stage:preprocessStageSchema,skill_slug:z.enum([preprocessSkills.graph,preprocessSkills.progression]),
 use_graph:z.boolean(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
});
const claimSchema=z.strictObject({target:z.enum(["node","edge","object","event"]),id:z.string().min(1).max(80),
 source:z.enum(["text","assumption"]),quote:z.string().trim().min(1).max(180).nullable(),note:z.string().trim().min(1).max(300)});
const claims=z.array(claimSchema).min(1).max(144);
export const graphProposalContent=z.strictObject({graph:scriptRelationGraphInput,claims});
export const progressionProposalContent=z.strictObject({track:storyEventTrackInputSchema,claims});
const common={schema:z.literal("forma-preprocess-candidate/v1"),basis:preprocessBasisSchema};
export const graphPreprocessCandidate=graphProposalContent.extend({...common,stage:z.literal("graph")});
export const progressionPreprocessCandidate=progressionProposalContent.extend({...common,stage:z.literal("progression")});
export const preprocessCandidateSchema=z.discriminatedUnion("stage",[graphPreprocessCandidate,progressionPreprocessCandidate]);
export type PreprocessCandidate=z.output<typeof preprocessCandidateSchema>;
export type PreprocessBasis=z.output<typeof preprocessBasisSchema>;
const requestBase={project_id:id,version_id:id.optional(),stage:preprocessStageSchema,use_graph:z.boolean().optional()};
export const preprocessRequestSchema=z.discriminatedUnion("op",[
 z.strictObject({op:z.literal("context"),...requestBase}),
 z.strictObject({op:z.literal("generate"),...requestBase}),
 z.strictObject({op:z.literal("validate"),candidate:preprocessCandidateSchema}),
 z.strictObject({op:z.literal("apply"),candidate:preprocessCandidateSchema,confirm:z.literal(true)}),
]);
export type PreprocessRequest=z.output<typeof preprocessRequestSchema>;
export const preprocessContentFor=(stage:z.output<typeof preprocessStageSchema>)=>stage==="graph"?graphProposalContent:progressionProposalContent;
export const preprocessCandidateFor=(stage:z.output<typeof preprocessStageSchema>)=>stage==="graph"?graphPreprocessCandidate:progressionPreprocessCandidate;
