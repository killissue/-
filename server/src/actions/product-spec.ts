import { and, eq } from "drizzle-orm";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineAction, z, type Ctx } from "../../../runtime/actions";
import {
  buildProductArtifacts,
  parseProductSpec,
  productSpecSchema,
  verifyProductSpec,
} from "../../../shared/product-spec/index.ts";
import { productSpecArtifactsSchema, type ProductSpecArtifacts } from "../../../shared/product-spec/record.ts";
import * as schema from "../schema";
import { audited, BusinessError } from "./lib/audit";
import {
  assertSafeSvg,
  resolveProjectArtifactDir,
  runIsolatedForma3d,
  writeArtifactFile,
} from "./lib/product-spec-workspace";

const address = z.strictObject({ project_id: z.number().int().positive() });
const version = z.number().int().nonnegative();
const write = address.extend({ expected_revision: version });

const viewSchema = z.strictObject({
  revision: version,
  spec: productSpecSchema.nullable(),
  verification: z.unknown().nullable(),
  artifacts: productSpecArtifactsSchema.nullable(),
});

const conflict = () => new BusinessError("产品规格已有新修订，请重新读取后再提交");

type Stored = {
  revision: number;
  spec: ReturnType<typeof parseProductSpec> | null;
  artifacts: ProductSpecArtifacts | null;
};

async function requireProject(ctx: Ctx, projectId: number) {
  const db = ctx.db<typeof schema>();
  const [project] = await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.id, projectId));
  if (!project) throw new BusinessError("项目不存在");
}

export async function readProductSpec(ctx: Ctx, projectId: number): Promise<Stored> {
  await requireProject(ctx, projectId);
  const db = ctx.db<typeof schema>();
  const [row] = await db.select().from(schema.projectProductSpecs).where(eq(schema.projectProductSpecs.projectId, projectId));
  if (!row) return { revision: 0, spec: null, artifacts: null };
  return {
    revision: row.revision,
    spec: parseProductSpec(JSON.parse(row.specJson)),
    artifacts: row.artifactsJson ? productSpecArtifactsSchema.parse(JSON.parse(row.artifactsJson)) : null,
  };
}

function compileArtifacts(spec: ReturnType<typeof parseProductSpec>): ProductSpecArtifacts | null {
  const verification = verifyProductSpec(spec);
  if (!verification.passed) return null;
  const built = buildProductArtifacts(spec);
  return {
    spec_sheet_svg: assertSafeSvg(built.specSheetSvg, "spec-sheet.svg"),
    blueprint_svg: assertSafeSvg(built.blueprintSvg, "blueprint.svg"),
    forma: built.forma,
    files: { spec_sheet: "spec-sheet.svg", blueprint: "blueprint.svg", forma: "product.forma" },
  };
}

function persistFiles(ctx: Ctx, projectId: number, artifacts: ProductSpecArtifacts) {
  const dir = resolveProjectArtifactDir(ctx.paths.data, projectId);
  writeArtifactFile(dir, "spec-sheet.svg", artifacts.spec_sheet_svg);
  writeArtifactFile(dir, "blueprint.svg", artifacts.blueprint_svg);
  writeArtifactFile(dir, "product.forma", artifacts.forma);
  return dir;
}

async function saveRow(
  ctx: Ctx,
  projectId: number,
  previous: Stored,
  spec: ReturnType<typeof parseProductSpec>,
  artifacts: ProductSpecArtifacts | null,
) {
  const specJson = JSON.stringify(spec);
  const artifactsJson = artifacts ? JSON.stringify(artifacts) : null;
  if (previous.revision > 0 && specJson === JSON.stringify(previous.spec) && artifactsJson === JSON.stringify(previous.artifacts)) {
    return previous;
  }
  const revision = previous.revision + 1;
  if (!Number.isSafeInteger(revision)) throw new BusinessError("产品规格修订号已达上限");
  const db = ctx.db<typeof schema>();
  const table = schema.projectProductSpecs;
  const values = { revision, specJson, artifactsJson };
  const updated = await (previous.revision === 0
    ? db.insert(table).values({ projectId, ...values }).onConflictDoNothing({ target: table.projectId }).returning({ revision: table.revision })
    : db.update(table).set(values).where(and(eq(table.projectId, projectId), eq(table.revision, previous.revision))).returning({ revision: table.revision }));
  if (!updated.length) throw conflict();
  ctx.invalidateQueries(["getProductSpec"]);
  return { revision, spec, artifacts };
}

function toView(stored: Stored) {
  return {
    revision: stored.revision,
    spec: stored.spec,
    verification: stored.spec ? verifyProductSpec(stored.spec) : null,
    artifacts: stored.artifacts,
  };
}

export const productSpecActions = {
  getProductSpec: defineAction({
    readOnly: true,
    description: "读取项目已保存的 product-spec@1、物理校验结果，以及已编译的只读规格卡与工程蓝图。没有规格时 revision 为 0。",
    request: address,
    response: viewSchema,
    handler: async (ctx, args) => toView(await readProductSpec(ctx, args.project_id)),
  }),
  saveProductSpec: defineAction({
    description: "按当前修订号保存项目的 product-spec@1。默认同时编译规格卡与装配/爆炸工程蓝图，写入项目数据目录。",
    request: write.extend({ spec: productSpecSchema, compile: z.boolean().optional() }),
    response: viewSchema,
    handler: (ctx, args) => audited(ctx, { module: "产品规格", action: "保存规格", targetType: "project", targetId: args.project_id }, async () => {
      const before = await readProductSpec(ctx, args.project_id);
      if (before.revision !== args.expected_revision) throw conflict();
      const spec = parseProductSpec(args.spec);
      const artifacts = args.compile === false
        ? (before.spec && JSON.stringify(spec) === JSON.stringify(before.spec) ? before.artifacts : null)
        : compileArtifacts(spec);
      if (artifacts) persistFiles(ctx, args.project_id, artifacts);
      return toView(await saveRow(ctx, args.project_id, before, spec, artifacts));
    }),
  }),
  compileProductSpec: defineAction({
    description: "按已保存的 product-spec@1 重新编译规格卡与工程蓝图。可选三维求值只通过隔离 CLI 子进程调用 forma-3d，不在服务进程内加载该包。",
    request: write.extend({ include_3d: z.boolean().optional() }),
    response: viewSchema,
    handler: (ctx, args) => audited(ctx, { module: "产品规格", action: "编译工程图", targetType: "project", targetId: args.project_id }, async () => {
      const before = await readProductSpec(ctx, args.project_id);
      if (!before.spec) throw new BusinessError("项目还没有产品规格");
      if (before.revision !== args.expected_revision) throw conflict();
      const artifacts = compileArtifacts(before.spec);
      if (!artifacts) throw new BusinessError("产品规格未通过物理校验");
      const dir = persistFiles(ctx, args.project_id, artifacts);
      if (args.include_3d) {
        const evaluated = runIsolatedForma3d(ctx.paths.root, dir);
        artifacts.forma_3d = { invoked: true, status: evaluated.status };
        if (!evaluated.ok) throw new BusinessError("forma-3d 求值未通过 WT=ok / NM=0");
        const drawn = readFileSync(resolve(dir, "blueprint-3d.svg"), "utf8");
        try {
          artifacts.forma_3d.blueprint_3d_svg = assertSafeSvg(drawn, "blueprint-3d.svg");
        } catch {
          artifacts.forma_3d.status = "unsafe-svg";
          throw new BusinessError("blueprint-3d.svg 未通过 SVG 安全校验");
        }
      } else {
        artifacts.forma_3d = { invoked: false, status: "skipped" };
      }
      return toView(await saveRow(ctx, args.project_id, before, before.spec, artifacts));
    }),
  }),
};
