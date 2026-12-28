import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  conditioningPacketSchema, packetDigestInput, type AssetRef, type ConditioningPacket,
} from "../shared/media-providers";

export type ConditioningExportInput = {
  artifact_root: string;
  stage_revision: number;
  shot_id?: string;
  start_sec: number;
  end_sec: number;
  contains_local_only: boolean;
  pass?: "clay" | "beauty";
  start_frame?: AssetRef;
  end_frame?: AssetRef;
  guide_video?: AssetRef;
  camera_summary?: ConditioningPacket["camera_summary"];
};

export function conditioningPacketSha256(packet: Pick<ConditioningPacket, "assets" | "pass" | "source">) {
  return createHash("sha256").update(packetDigestInput(packet)).digest("hex");
}

export async function writeConditioningPacket(input: ConditioningExportInput) {
  const pass = input.pass ?? "clay";
  const assets = {
    ...(input.start_frame ? { start_frame: input.start_frame } : {}),
    ...(input.end_frame ? { end_frame: input.end_frame } : {}),
    ...(input.guide_video ? { guide_video: input.guide_video } : {}),
  };
  const draft = {
    schema_version: "conditioning-packet@1" as const,
    source: {
      kind: "story_stage" as const,
      stage_revision: input.stage_revision,
      ...(input.shot_id ? { shot_id: input.shot_id } : {}),
      start_sec: input.start_sec,
      end_sec: input.end_sec,
      contains_local_only: input.contains_local_only,
    },
    pass,
    assets,
    ...(input.camera_summary ? { camera_summary: input.camera_summary } : {}),
    packet_sha256: "0".repeat(64),
  };
  const packet = conditioningPacketSchema.parse({
    ...draft,
    packet_sha256: conditioningPacketSha256(draft),
  });
  await mkdir(input.artifact_root, { recursive: true });
  const path = resolve(input.artifact_root, "packet.json");
  await writeFile(path, JSON.stringify(packet, null, 2));
  return { path, packet };
}
