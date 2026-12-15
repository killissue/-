import { reverseSkillPoster } from "../server/src/reverse-video";
import { z } from "zod";
import { styleKind, styleLabels } from "../shared/reverse-style";
import { archiveReverseSkill, buildReverseSkill, reverseSkillDigest, validSkillName, type ReversePacket } from "../shared/reverse-package";

export const installRequest = z.strictObject({
  slug: z.string().refine(validSkillName, "Skill 名称无效"),
  kind: styleKind,
  omitCover: z.boolean().optional(),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});

// 只从服务端保存的提炼记录构建附件，不接受浏览器传入的路径或文件。
export async function installReverseSkill(
  packet: ReversePacket, input: z.infer<typeof installRequest>, projectId: number,
  call: (name: string, args: unknown) => Promise<unknown>, folder:string,
) {
  const { slug, kind, digest } = input;
  const kit = buildReverseSkill(packet, slug, kind, input.omitCover);
  if (await reverseSkillDigest(kit) !== digest) throw Error("项目资料或导出版本已变化，请重新打开导出窗口。");
  const profile = packet.styles![kind]!;
  // 对同一份手法换名导出，仍然复用首次安装的资料。
  const signature = await reverseSkillDigest(buildReverseSkill(packet, "reverse-style", kind, true));
  const poster = kit.cover && await reverseSkillPoster(folder,kit.cover.id,kit.cover.second);
  const archive = await archiveReverseSkill(kit,poster);
  const tags = [...new Set(["逆向 Skill", styleLabels[kind], "Skill", slug,
    ...profile.rules.flatMap(rule => [rule.group, rule.title])])].slice(0, 40);
  const result = await call("saveDesignResource", {
    catalog: "design-assets", id: slug, expected: null,
    entry: {
      kind: "recipe", storage: "long_term", project_id: projectId, reverse_skill: { kind, signature },
      title: profile.name + " · " + styleLabels[kind] + " Skill", summary: profile.description,
      source: "工作台逆向项目 #" + projectId, keywords: tags,
      guide: "/guides/design-assets/" + slug + "/methods.md",
      keep: "按新项目需要选用 " + profile.rules.length + " 条候选手法中的适用项。",
      replace: "使用当前项目的主题、素材与文案。", note: "可在文案和审片批注中引用。安装不改变验证状态。",
    },
    files: [
      ...(poster ? [{ role:"poster", name:"preview.jpg", data_base64:poster.toString("base64") }] : []),
      { role: "archive", name: slug + ".zip", data_base64: Buffer.from(archive).toString("base64") },
      ...(["methods.md", "skill-map.html"] as const).map(name => ({
        role: "file", name, label: name === "methods.md" ? "下载手法表" : "下载思维导图",
        data_base64: Buffer.from(kit.files[("references/" + name) as keyof typeof kit.files]).toString("base64"),
      })),
    ],
  }) as { id: string; reused?: boolean };
  return { id: result.id, reused: !!result.reused };
}
