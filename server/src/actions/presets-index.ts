// 由 server/src/actions.ts 原样迁出（拆分第 7 组，2026-11-22），逻辑未改。
import { asc, desc, eq } from "drizzle-orm";
import { type ActionsModule, defineAction, z } from "../../../runtime/actions";
import { DESIGN_SYSTEMS } from "../design-systems";
import { GUIDES } from "../guides";
import * as schema from "../schema";
import { logOp } from "./lib/audit";
import { parseStringArray } from "./lib/parse";
import { EXTRA_CAPABILITIES, MATERIAL_COLOR_CAPABILITY, MWG_CAPABILITY, PRESET_CAPABILITIES, PRESET_LESSONS, VIZ3D_CAPABILITY, VIZ3D_E2E_EVIDENCE } from "./lib/presets";
import { briefText, indexResponseSchema } from "./lib/run";

export const presetsIndexActions = {
  seedPresets: defineAction({
    description:
      "首次使用时写入预置数据：示例项目、4 条能力记录、3 条经验；表非空则跳过，不覆盖用户数据。另按 slug 幂等补入「OpenDesign 设计系统库」（已接通）、「Material Color Utilities 配色算法」（外部执行，支持导入）与创作链缺环三条（程序化音频合成 / ffmpeg 剪辑合成 / Muse 文件存储分发，均仅登记）能力记录，并把既有的 Modern Web Guidance 记录定向更新为知识面「已接通」口径、既有的 viz3d 记录定向更新为 MCP 面「已接通」口径、既有的 Material Color Utilities 记录定向更新为本机配色导入口径（验收法含 tonal-spot 与 2021 基线差异说明、备注含 0.3.0 本机实测证据，均不新增重复记录），且给 viz3d 记录幂等追加 V0.3 第二刀的端到端复验证据段（备注与 checks，不改其余字段）。",
    request: z.object({}),
    response: z.object({ seeded: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      let seeded = false;

      const existingProjects = await db.select().from(schema.projects).limit(1);
      if (existingProjects.length === 0) {
        const [p] = await db
          .insert(schema.projects)
          .values({
            name: "骗局：从毛孔到破口",
            goal: "科普短片文案",
          })
          .returning({ id: schema.projects.id });
        if (p) {
          await db.insert(schema.projectVersions).values({
            projectId: p.id,
            versionNo: 1,
            script:
              "（示例占位文案，可编辑）\n\n这里填写《骗局：从毛孔到破口》的原文案正文。",
            changeReason: "初始版本（示例项目）",
            sourceVersionNo: null,
          });
        }
        seeded = true;
      }

      const existingCaps = await db.select().from(schema.capabilities).limit(1);
      if (existingCaps.length === 0) {
        for (const c of PRESET_CAPABILITIES) {
          await db.insert(schema.capabilities).values({
            slug: c.slug,
            name: c.name,
            description: c.description,
            version: c.version,
            repoUrl: c.repo_url,
            license: c.license,
            attribution: c.attribution,
            kind: c.kind,
            interfacesJson: JSON.stringify(c.interfaces),
            inputs: c.inputs,
            outputs: c.outputs,
            checksJson: JSON.stringify(c.checks),
            triggersJson: JSON.stringify(c.triggers),
            status: c.status,
            notes: c.notes,
          });
        }
        seeded = true;
      }

      // 设计系统库 + 配色算法 + 创作链缺环三条能力：按 slug 幂等补入（已存在则不动，不覆盖用户改动）
      for (const c of EXTRA_CAPABILITIES) {
        const [existing] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, c.slug))
          .limit(1);
        if (!existing) {
          await db.insert(schema.capabilities).values({
            slug: c.slug,
            name: c.name,
            description: c.description,
            version: c.version,
            repoUrl: c.repo_url,
            license: c.license,
            attribution: c.attribution,
            kind: c.kind,
            interfacesJson: JSON.stringify(c.interfaces),
            inputs: c.inputs,
            outputs: c.outputs,
            checksJson: JSON.stringify(c.checks),
            triggersJson: JSON.stringify(c.triggers),
            status: c.status,
            notes: c.notes,
          });
          seeded = true;
        }
      }

      // Modern Web Guidance 知识面接通：对既有记录做定向更新（按 slug 更新原记录，不新增重复）；
      // 仅当它还停留在「仅登记」旧口径时才更新，已接通后不再覆盖（避免抹掉用户后续改动）
      {
        const [mwg] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, MWG_CAPABILITY.slug))
          .limit(1);
        if (mwg && mwg.status !== "wired") {
          await db
            .update(schema.capabilities)
            .set({
              description: MWG_CAPABILITY.description,
              interfacesJson: JSON.stringify(MWG_CAPABILITY.interfaces),
              inputs: MWG_CAPABILITY.inputs,
              outputs: MWG_CAPABILITY.outputs,
              checksJson: JSON.stringify(MWG_CAPABILITY.checks),
              status: "wired",
              notes: MWG_CAPABILITY.notes,
              updatedAt: new Date(),
            })
            .where(eq(schema.capabilities.id, mwg.id));
          seeded = true;
        }
      }

      // viz3d / 67js MCP 面接通：对既有记录做定向更新（按 slug 更新原记录，禁止新增重复）；
      // 仅当它还停留在「仅登记」旧口径时才更新，已接通后不再覆盖（避免抹掉用户后续改动）
      {
        const [viz] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, VIZ3D_CAPABILITY.slug))
          .limit(1);
        if (viz && viz.status !== "wired") {
          await db
            .update(schema.capabilities)
            .set({
              description: VIZ3D_CAPABILITY.description,
              version: VIZ3D_CAPABILITY.version,
              interfacesJson: JSON.stringify(VIZ3D_CAPABILITY.interfaces),
              inputs: VIZ3D_CAPABILITY.inputs,
              outputs: VIZ3D_CAPABILITY.outputs,
              checksJson: JSON.stringify(VIZ3D_CAPABILITY.checks),
              status: "wired",
              notes: VIZ3D_CAPABILITY.notes,
              updatedAt: new Date(),
            })
            .where(eq(schema.capabilities.id, viz.id));
          seeded = true;
        }
      }

      // 补足历史 Material Color Utilities 证据，状态沿用本机能力口径。
      {
        const [mc] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, MATERIAL_COLOR_CAPABILITY.slug))
          .limit(1);
        if (mc) {
          const checks = parseStringArray(mc.checksJson);
          const hasNewCheck = checks.some((c) => c.includes("不宣称逐值复现"));
          const hasEvidence = mc.notes.includes("scheme-evidence.json");
          if (mc.status !== MATERIAL_COLOR_CAPABILITY.status || !hasNewCheck || !hasEvidence) {
            await db
              .update(schema.capabilities)
              .set({
                description: MATERIAL_COLOR_CAPABILITY.description,
                version: MATERIAL_COLOR_CAPABILITY.version,
                interfacesJson: JSON.stringify(MATERIAL_COLOR_CAPABILITY.interfaces),
                inputs: MATERIAL_COLOR_CAPABILITY.inputs,
                outputs: MATERIAL_COLOR_CAPABILITY.outputs,
                checksJson: JSON.stringify(MATERIAL_COLOR_CAPABILITY.checks),
                status: MATERIAL_COLOR_CAPABILITY.status,
                notes: MATERIAL_COLOR_CAPABILITY.notes,
                updatedAt: new Date(),
              })
              .where(eq(schema.capabilities.id, mc.id));
            seeded = true;
          }
        }
      }

      // viz3d V0.3 第二刀：端到端复验证据按 slug 定向追加（不新增记录、不改其余字段）；
      // 已接通的旧记录也补——仅当备注与 checks 都还没有这段证据时才追加，重复执行不重复追加
      {
        const [viz] = await db
          .select()
          .from(schema.capabilities)
          .where(eq(schema.capabilities.slug, VIZ3D_CAPABILITY.slug))
          .limit(1);
        if (viz) {
          const marker = "d98beb3c-16e3-4aac-8877-11ebf8949486";
          const checks = parseStringArray(viz.checksJson);
          const notesHas = viz.notes.includes(marker);
          const checksHas = checks.some((c) => c.includes(marker));
          if (!notesHas || !checksHas) {
            await db
              .update(schema.capabilities)
              .set({
                notes: notesHas
                  ? viz.notes
                  : `${viz.notes}${viz.notes ? " " : ""}${VIZ3D_E2E_EVIDENCE}`,
                checksJson: JSON.stringify(
                  checksHas ? checks : [...checks, VIZ3D_E2E_EVIDENCE],
                ),
                updatedAt: new Date(),
              })
              .where(eq(schema.capabilities.id, viz.id));
            seeded = true;
          }
        }
      }

      const existingLessons = await db.select().from(schema.lessons);
      if (existingLessons.length === 0) {
        for (const l of PRESET_LESSONS) {
          await db.insert(schema.lessons).values({
            rule: l.rule,
            why: l.why,
            checkText: l.check_text,
            triggersJson: JSON.stringify(l.triggers),
            status: l.status,
            failReason: l.fail_reason,
            sourceProject: l.source_project,
          });
        }
        seeded = true;
      } else {
        // 既有种子经验（triggers 字段上线前写入的）按 rule 精确匹配补触发词：
        // 仅当该条 triggers 仍为空时补，不覆盖用户已编辑的触发词、不新增重复
        for (const l of PRESET_LESSONS) {
          const row = existingLessons.find((x) => x.rule === l.rule);
          if (row && parseStringArray(row.triggersJson).length === 0) {
            await db
              .update(schema.lessons)
              .set({
                triggersJson: JSON.stringify(l.triggers),
                updatedAt: new Date(),
              })
              .where(eq(schema.lessons.id, row.id));
          }
        }
      }

      if (seeded) {
        await logOp(
          ctx,
          {
            module: "system",
            action: "写入预置数据",
            targetType: "system",
            detail:
              "预置数据写入（示例项目 / 能力记录 / 经验 / MWG 知识面接通定向更新，幂等：已存在不覆盖）",
          },
          "success",
        );
        ctx.invalidateQueries();
      }
      return { seeded };
    },
  }),

  // ----- 项目与版本 -----

  getIndex: defineAction({
    description:
      "全系统「地图」轻量索引（只读）：按「根索引 → 原语分组 → 实体指针」三层返回——项目（id/名/版本数/场景数）、能力（slug/名/状态/一句话）、设计系统（总数与官方/底座/其余分组计数，附 listDesignSystems 指针）、指南（总数与分类计数，附 listGuides 指针）、经验（按状态计数）、执行单（按状态计数）、三维配方（总数与按项目计数）。只给名称、一句话、状态、计数与指针，不带任何全文，载荷远小于 exportAll；细节按指针去对应模块/动作取。",
    request: z.object({}),
    response: indexResponseSchema,
    async handler(ctx): Promise<z.infer<typeof indexResponseSchema>> {
      const db = ctx.db<typeof schema>();
      const projectRows = await db
        .select()
        .from(schema.projects)
        .orderBy(desc(schema.projects.updatedAt));
      const versionRows = await db
        .select({ projectId: schema.projectVersions.projectId })
        .from(schema.projectVersions);
      const sceneRowsAll = await db
        .select({ projectId: schema.scenes.projectId })
        .from(schema.scenes);
      const capRows = await db
        .select()
        .from(schema.capabilities)
        .orderBy(asc(schema.capabilities.id));
      const lessonRows = await db
        .select()
        .from(schema.lessons)
        .orderBy(desc(schema.lessons.id));
      const runRows = await db
        .select({
          id: schema.runs.id,
          title: schema.runs.title,
          status: schema.runs.status,
          projectId: schema.runs.projectId,
        })
        .from(schema.runs)
        .orderBy(desc(schema.runs.id));
      const recipeRows = await db
        .select({ projectId: schema.recipes3d.projectId })
        .from(schema.recipes3d);
      const countBy = <K,>(rows: { projectId: K }[]): Map<K, number> => {
        const m = new Map<K, number>();
        for (const r of rows) m.set(r.projectId, (m.get(r.projectId) ?? 0) + 1);
        return m;
      };
      const versionCountByProject = countBy(versionRows);
      const sceneCountByProject = countBy(sceneRowsAll);
      const recipeCountByProject = countBy(recipeRows);
      const projectNameById = new Map(projectRows.map((p) => [p.id, p.name]));
      const dsOfficial = DESIGN_SYSTEMS.filter(
        (d) => d.badge === "official",
      ).length;
      const dsBase = DESIGN_SYSTEMS.filter((d) => d.badge === "base").length;
      const guideCatCounts = new Map<string, number>();
      for (const g of GUIDES) {
        guideCatCounts.set(g.category, (guideCatCounts.get(g.category) ?? 0) + 1);
      }
      const lessonCount = (st: string) =>
        lessonRows.filter((l) => l.status === st).length;
      const runCount = (st: string) =>
        runRows.filter((r) => r.status === st).length;
      return {
        root: {
          name: "导演台 Creative Harness",
          generated_at: new Date().toISOString(),
          note: "根索引：本页即全系统地图——先看分组与计数，需要细节再按 pointer 去对应模块取全文（渐进式披露：启动给地图，执行时按需取细节）。",
        },
        groups: [
          {
            key: "projects",
            label: "创作项目",
            blurb: "项目与只增不改的版本、视觉规划场景的归属根。",
            module: "projects",
            pointer: "listProjects / getProject",
            count: projectRows.length,
            subgroups: [
              { label: "版本总数", count: versionRows.length },
              { label: "场景总数", count: sceneRowsAll.length },
            ],
            entities: projectRows.map((p) => ({
              ref: String(p.id),
              name: p.name,
              status: "",
              blurb: briefText(p.goal),
              meta: `${versionCountByProject.get(p.id) ?? 0} 个版本 · ${sceneCountByProject.get(p.id) ?? 0} 个场景`,
            })),
          },
          {
            key: "capabilities",
            label: "能力中心",
            blurb: "统一注册表：每条能力如实区分「已接通」与「仅登记·手动调用」。",
            module: "capabilities",
            pointer: "listCapabilities",
            count: capRows.length,
            subgroups: [
              {
                label: "已接通",
                count: capRows.filter((c) => c.status === "wired").length,
              },
              {
                label: "仅登记",
                count: capRows.filter(
                  (c) => c.status === "registered-manual",
                ).length,
              },
            ],
            entities: capRows.map((c) => ({
              ref: c.slug,
              name: c.name,
              status: c.status,
              blurb: briefText(c.description),
              meta: `${parseStringArray(c.checksJson).length} 条验收法`,
            })),
          },
          {
            key: "designSystems",
            label: "设计系统库",
            blurb: "内置只读索引：文件夹即契约，任务包按路径引用 DESIGN.md 与令牌文件。",
            module: "plan",
            pointer: "listDesignSystems",
            count: DESIGN_SYSTEMS.length,
            subgroups: [
              { label: "官方原版", count: dsOfficial },
              { label: "Token 底座", count: dsBase },
              {
                label: "其余",
                count: DESIGN_SYSTEMS.length - dsOfficial - dsBase,
              },
            ],
            entities: DESIGN_SYSTEMS.filter((d) => d.badge !== "").map(
              (d) => ({
                ref: d.id,
                name: d.name,
                status: d.badge,
                blurb: briefText(`${d.category} · ${d.source}`),
                meta: [d.color, d.font].filter(Boolean).join(" · "),
              }),
            ),
          },
          {
            key: "guides",
            label: "指南库",
            blurb: "Modern Web Guidance 知识面：场景按 id 挂载，任务包按 guides/<id>.md 引用全文。",
            module: "plan",
            pointer: "listGuides",
            count: GUIDES.length,
            subgroups: [...guideCatCounts.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([label, count]) => ({ label, count })),
            entities: [],
          },
          {
            key: "lessons",
            label: "经验沉淀",
            blurb: "AI经验资源库：全库关键词检索候选、已验证与失败记录；先看摘要，再按编号读取完整依据。任务包另按场景触发词带入适用经验。",
            module: "lessons",
            pointer: "searchLessons / getLesson",
            count: lessonRows.length,
            subgroups: [
              { label: "候选", count: lessonCount("candidate") },
              { label: "已验证", count: lessonCount("verified") },
              { label: "失败", count: lessonCount("failed") },
            ],
            entities: lessonRows.slice(0, 8).map((l) => ({
              ref: String(l.id),
              name: briefText(l.rule, 48),
              status: l.status,
              blurb: briefText(l.why),
              meta: l.sourceProject,
            })),
          },
          {
            key: "runs",
            label: "执行单",
            blurb: "任务包快照的领取执行与回写：分批交付、批注重渲、完成回写逐项验收。",
            module: "runs",
            pointer: "listRuns",
            count: runRows.length,
            subgroups: [
              { label: "待领取", count: runCount("pending") },
              { label: "已领取", count: runCount("claimed") },
              { label: "执行中", count: runCount("running") },
              { label: "已完成", count: runCount("done") },
              { label: "失败", count: runCount("failed") },
            ],
            entities: runRows.slice(0, 5).map((r) => ({
              ref: String(r.id),
              name: r.title,
              status: r.status,
              blurb: projectNameById.get(r.projectId) ?? "",
              meta: "",
            })),
          },
          {
            key: "recipes3d",
            label: "三维配方",
            blurb: "67js.scene 配方记录：带 content_hash 漂移检测，任务包只放引用与计数。",
            module: "plan",
            pointer: "listRecipes3d",
            count: recipeRows.length,
            subgroups: projectRows
              .filter((p) => (recipeCountByProject.get(p.id) ?? 0) > 0)
              .map((p) => ({
                label: p.name,
                count: recipeCountByProject.get(p.id) ?? 0,
              })),
            entities: [],
          },
        ],
      };
    },
  }),
} satisfies ActionsModule;
