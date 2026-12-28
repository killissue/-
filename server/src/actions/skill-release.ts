import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { relative, resolve, sep, isAbsolute } from "node:path";
import { type ActionsModule, type Ctx, defineAction, z } from "../../../runtime/actions";
import { parseRunSteps } from "../../../shared/execution";
import { systemIdSchema, unitEvidenceSchema, unitIdSchema } from "../../../shared/design-unit";
import { getDesignRegistry, type RegistryUnit } from "../design-registry";
import { BusinessError } from "./lib/audit";
import { designSystemsDir, unitReviewWarnings } from "./lib/design-unit-lookup";
import { asRecord } from "./lib/parse";
import { getRunRow, parseRunBatches } from "./lib/run";

function readPortableSkill(ctx: Ctx, unit: RegistryUnit) {
  if (unit.manifest.kind !== "skill" || unit.manifest.io?.input !== "SKILL.md") {
    throw new BusinessError("首版只分发自包含 Skill：入口请设为单元内的 SKILL.md");
  }
  const base = realpathSync(designSystemsDir(ctx));
  const path = resolve(base, unit.dir, "SKILL.md");
  const target = realpathSync(path);
  const rel = relative(base, target);
  if (rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel) || !lstatSync(path).isFile()) {
    throw new BusinessError("SKILL.md 必须是设计单元内的本地普通文件");
  }
  const allowed = new Set(["unit.json", "SKILL.md", ".versions"]);
  if (readdirSync(resolve(path, "..")).some(name => !allowed.has(name))) {
    throw new BusinessError("此单元含配套文件，首版仅允许导出单文件 Skill");
  }
  if (lstatSync(path).size > 64 * 1024) throw new BusinessError("SKILL.md 超过 64 KiB");
  const bytes = readFileSync(path);
  const text = bytes.toString("utf8");
  const yaml = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1] ?? "";
  const slug = unit.manifest.id.split("/").at(-1)!;
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) || !new RegExp(`^name:[ \\t]*${slug}[ \\t]*\\r?$`, "m").test(yaml) ||
      !/^description:\s*[^\s]/m.test(yaml) || !unit.manifest.source.license.trim()) {
    throw new BusinessError("SKILL.md 需有匹配单元名称的 name、description，并在单元登记许可");
  }
  return { slug, bytes, hash: createHash("sha256").update(bytes).digest("hex") };
}

async function evidenceFileHash(ctx: Ctx, ref: string) {
  try {
    const [prefix, ...parts] = ref.split("/");
    if (parts.some(part => !part || part === "." || part === ".." || /[\\?#:%]/.test(part))) return null;
    const base = realpathSync(prefix === "deliverables" ? ctx.paths.deliverables : resolve(ctx.paths.library, "试跑证据"));
    const path = realpathSync(resolve(base, ...parts));
    const rel = relative(base, path);
    if (!rel || rel === ".." || rel.startsWith(".." + sep) || isAbsolute(rel)) return null;
    const info = lstatSync(path);
    if (!info.isFile() || info.size === 0) return null;
    const hash = createHash("sha256");
    for await (const part of createReadStream(path)) hash.update(part);
    return hash.digest("hex");
  } catch { return null; }
}

const asList = (value: unknown): unknown[] => Array.isArray(value) ? value : [];

export async function validateSkillRetest(ctx: Ctx, unit: RegistryUnit, evidence: z.infer<typeof unitEvidenceSchema>[]) {
  if (new Set(evidence.map(item => item.run_id)).size < 2) throw new BusinessError("Skill 需要原始验收和另一镜头的独立复测，不能复用同一执行单");
  const slug = unit.manifest.id.split("/").at(-1)!;
  const origin = asRecord(unit.manifest.body?.provenance);
  const originalBatches = new Set(asList(origin?.batch_ids));
  const samples: { run: number; batch: string; scene: string; hash: string; retest: boolean }[] = [];
  for (const item of evidence) {
    const run = await getRunRow(ctx, item.run_id);
    const batch = parseRunBatches(run.batchesJson).find(b => b.id === item.batch_id);
    if (!batch?.reviewed_at || batch.checks?.some(check => check.result === "fail")) continue;
    let pack;
    try { pack = asRecord(JSON.parse(run.taskPackJson)); } catch { continue; }
    const sceneIds = asList(pack?.scenes).map(x => asRecord(x)?.id).filter((x): x is string => typeof x === "string");
    const covered = sceneIds.filter(id => batch.covers.some(address => address === id || address.startsWith(id + ".")));
    const scene = (covered.length === 1 ? covered[0] : !covered.length && batch.full_timeline && sceneIds.length === 1 ? sceneIds[0] : undefined);
    const asset = batch.outputs.find(output => /^(?:deliverables|viz3d-run)\/.+\.(mp4|webm)$/i.test(output.ref));
    if (!scene || !asset) continue;
    const frozen = asList(asRecord(pack?.designStack)?.selected_units).map(asRecord).some(x => x?.id === unit.manifest.id && x.system_id === unit.system_id &&
      x.version === unit.manifest.version && x.content_hash === unit.content_hash);
    const used = parseRunSteps(run.stepsJson).some(step => step.status === "completed" && step.usage?.some(usage => usage.kind === "skill" &&
      usage.slug === slug && usage.version === unit.manifest.version && usage.at <= batch.reviewed_at!));
    const hash = await evidenceFileHash(ctx, asset.ref);
    if (hash) samples.push({ run: run.id, batch: batch.id, scene: `${run.projectId}:${scene}`, hash, retest: frozen && used });
  }
  const verified = samples.some(a => (!origin?.run_id || !originalBatches.size || (a.run === origin.run_id && originalBatches.has(a.batch))) &&
    samples.some(b => b.retest && a.run !== b.run && a.scene !== b.scene && a.hash !== b.hash));
  if (!verified) throw new BusinessError("需要原始验收批次和另一个镜头的验收批次；复测须冻结并实际记录该版本 Skill 的使用");
  // Compound Skills may be verified, but their export needs a companion-file manifest.
  try { return readPortableSkill(ctx, unit).hash; }
  catch { return undefined; }
}

export const skillReleaseActions = {
  exportVerifiedSkill: defineAction({
    readOnly: true,
    description: "下载已用另一镜头复测并经用户验收的单文件 Skill（tar.gz）。不导出项目或证据，不安装或执行任何内容。",
    request: z.object({ system_id: systemIdSchema, id: unitIdSchema, expected_hash: z.string().min(1).max(80) }),
    response: z.object({ filename: z.string(), archive_base64: z.string(), sha256: z.string() }),
    async handler(ctx, args) {
      const reg = getDesignRegistry(true, designSystemsDir(ctx));
      const unit = reg.units.find(x => x.system_id === args.system_id && x.manifest.id === args.id && x.origin === "manifest");
      if (!unit || unit.content_hash !== args.expected_hash) throw new BusinessError("单元不存在或已变更，请刷新");
      if (unit.manifest.kind !== "skill" || unit.manifest.status !== "verified") throw new BusinessError("候选 Skill 不可分发");
      const status = [...(unit.manifest.status_history ?? [])].reverse().find(x => x.kind === "status" && x.version === unit.manifest.version);
      if (!status?.skill_release_sha256 || status.to !== "verified") throw new BusinessError("这个版本还没有独立镜头复测记录");
      if ((await unitReviewWarnings(ctx)).get(args.id)?.length) throw new BusinessError("Skill 有未关闭的复核案件，暂缓分发");
      for (const proof of status.evidence) {
        const run = await getRunRow(ctx, proof.run_id);
        if (!parseRunBatches(run.batchesJson).some(batch => batch.id === proof.batch_id && batch.reviewed_at)) {
          throw new BusinessError("复测证据已缺失或未验收，请重新核对");
        }
      }
      const skill = readPortableSkill(ctx, unit);
      if (skill.hash !== status.skill_release_sha256) throw new BusinessError("Skill 内容已改变，请复测当前版本");
      const archive = new Bun.Archive({ [`${skill.slug}/SKILL.md`]: skill.bytes }, { compress: "gzip" });
      return { filename: `${skill.slug}-${unit.manifest.version}.tar.gz`, archive_base64: Buffer.from(await archive.bytes()).toString("base64"), sha256: skill.hash };
    },
  }),
} satisfies ActionsModule;
