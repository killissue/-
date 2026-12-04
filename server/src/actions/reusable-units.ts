import { createHash } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { systemIdSchema, unitIdSchema } from "../../../shared/design-unit";
import { builtInResourceKind, builtInSkillKind, builtInUnitRef, reuseBenefits } from "../../../shared/skill-kind";
import { getDesignRegistry, type RegistryUnit } from "../design-registry";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import { capOut } from "./lib/capability";
import { designSystemsDir, unitReviewWarnings } from "./lib/design-unit-lookup";
import { getRunRow, parseRunBatches } from "./lib/run";

function isInside(root: string, file: string) {
  const path = relative(root, file);
  return path && path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

export async function readBuiltInSkillGuidance(systemsDir: string, unit: RegistryUnit) {
  try {
    const base = await realpath(systemsDir);
    const folder = await realpath(resolve(base, unit.dir));
    const entry = await realpath(resolve(folder, "SKILL.md"));
    if (!isInside(base, folder) || !isInside(folder, entry) || !(await stat(entry)).isFile()) return "";
    return (await Bun.file(entry).slice(0, 9600).text()).trim().slice(0, 4200);
  } catch {
    return "";
  }
}

const supportedKinds = new Set(["skill", "tool", "template", "recipe", "algorithm", "dataset", "style"]);
const benefitSchema = z.object({
  dimension: z.enum(["new-capability", "efficiency", "quality", "interaction"]),
  comparison: z.string().trim().min(1).max(500),
});

export const reusableUnitActions = {
  promoteReusableUnit: defineAction({
    description: "AI 或用户将已验证且生产就绪的设计单元升为可长期选用的内置 Skill 或资源。说明相对原做法新增了什么能力，或在哪些任务中明显提升了效率、质量或交互体验。核对当前内容哈希、来源许可、此版本的真实验收记录和待复核状态。未完成复测的候选继续试制。重复调用同一版本返回已有登记。",
    request: z.object({
      system_id: systemIdSchema, id: unitIdSchema, expected_hash: z.string().regex(/^[a-f0-9]{64}$/),
      benefits: z.array(benefitSchema).min(1).max(4).refine(items => new Set(items.map(item => item.dimension)).size === items.length),
    }),
    response: z.object({ id: z.number().int().positive(), slug: z.string(), version: z.string() }),
    async handler(ctx, args) {
      return audited(ctx, { module: "intake", action: "升格长期复用", targetType: "capability", targetLabel: `${args.system_id}/${args.id}` }, async () => {
        const dir = designSystemsDir(ctx);
        const unit = getDesignRegistry(true, dir).units.find(item => item.system_id === args.system_id && item.manifest.id === args.id);
        if (!unit || unit.origin !== "manifest" || !supportedKinds.has(unit.manifest.kind)) {
          throw new BusinessError("请选择有正式单元清单的 Skill 或可执行资源。");
        }
        const m = unit.manifest;
        if (unit.content_hash !== args.expected_hash) throw new BusinessError("单元版本已变化，请重新检查后再升格。");
        const ready = m.production_ready;
        if (m.status !== "verified" || !ready) throw new BusinessError("请先完成验收，并补齐生产就绪的适用范围、依赖、复现和验收要求。");
        if (!m.source.license.trim() || !m.description.trim()) throw new BusinessError("请先补齐来源许可和用途说明。");
        if ((await unitReviewWarnings(ctx)).has(m.id)) throw new BusinessError("该单元有待复核的案件，请先完成复核。");
        const skill = m.kind === "skill";
        const evidence = (m.status_history ?? []).filter(event => event.version === m.version && event.kind === "status" && event.to === "verified")
          .flatMap(event => event.evidence);
        const acceptedRuns = new Set<number>();
        for (const { run_id, batch_id } of evidence) {
          const run = await getRunRow(ctx, run_id);
          const batch = parseRunBatches(run.batchesJson).find(b => b.id === batch_id);
          if (batch?.reviewed_at && !batch.checks?.some(check => check.result === "fail")) acceptedRuns.add(run_id);
        }
        if (acceptedRuns.size < (skill ? 2 : 1)) throw new BusinessError("该版本缺少有效验收证据，Skill 还需另一执行单的独立复测。");
        if (skill && !(await readBuiltInSkillGuidance(dir, unit))) throw new BusinessError("Skill 的本地 SKILL.md 无法读取。");

        const identity = createHash("sha256").update(`${unit.system_id}/${m.id}`).digest("hex").slice(0, 20);
        const slug = `builtin-${identity}`;
        const db = ctx.db<typeof schema>();
        const [existing] = await db.select().from(schema.capabilities).where(eq(schema.capabilities.slug, slug)).limit(1);
        if (existing && existing.kind !== (skill ? builtInSkillKind : builtInResourceKind)) throw new BusinessError("内置登记标识已被其他能力使用。");
        if (existing && builtInUnitRef(capOut(existing))?.content_hash === unit.content_hash) {
          return { id: existing.id, slug, version: m.version };
        }
        const benefits = args.benefits.map(item => `${reuseBenefits[item.dimension]}：${item.comparison}`).join("；");
        const values = {
          slug, name: m.name, description: m.description, version: m.version, kind: skill ? builtInSkillKind : builtInResourceKind,
          repoUrl: m.source.url, license: m.source.license, attribution: m.source.attribution,
          interfacesJson: JSON.stringify([{ face: skill ? "skill" : "file", note: `${unit.ref}#${unit.content_hash}` }]),
          inputs: ready.applies_when.join("；"), outputs: ready.reproduce, checksJson: JSON.stringify(ready.acceptance),
          triggersJson: JSON.stringify(m.triggers), status: "registered-manual" as const,
          notes: `${benefits}。验收执行单：${[...acceptedRuns].map(id => "#"+id).join("、")}。`,
        };
        const id = existing ? existing.id : (await db.insert(schema.capabilities).values(values).returning({ id: schema.capabilities.id }))[0]!.id;
        if (existing) await db.update(schema.capabilities).set({ ...values, updatedAt: new Date() }).where(eq(schema.capabilities.id, id));
        ctx.invalidateQueries();
        return { id, slug, version: m.version };
      }, result => ({
        targetId: result.id,
        detail: `${result.version} · ${args.benefits.map(item => `${reuseBenefits[item.dimension]}：${item.comparison}`).join("；")}`,
      }));
    },
  }),
} satisfies ActionsModule;
