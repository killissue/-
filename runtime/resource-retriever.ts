import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { retrieveResourceCandidates, type RetrievalCandidate, type RetrievalQuery, type RetrievalRecord } from "../shared/resource-retrieval";
import { capabilityDependencyStatus, probeLocalReadiness, type ReadinessProbePaths } from "./readiness-probe";

export type LoadedResourceGuide = {
  id: string;
  title: string;
  guide: string | null;
  excerpt: string;
  truncated: boolean;
};

function localGuidePath(library: string, record: RetrievalRecord): string | null {
  if (typeof record.guide !== "string" || !record.guide.startsWith("/guides/")) return null;
  const relative = record.guide.replace(/^\/guides\//, "");
  if (relative.includes("..")) return null;
  return resolve(library, "guides", relative);
}

export function readinessLookup(paths: ReadinessProbePaths) {
  return (slug: string) => {
    const mapped = capabilityDependencyStatus(paths, slug);
    if (mapped.status !== "unknown") return mapped;
    const snap = probeLocalReadiness(paths);
    const item = (snap.dependencies as Record<string, { status: string; detail: string } | undefined>)[slug];
    if (!item) return { status: "unknown" as const };
    return item.status === "ready"
      ? { status: "ready" as const, detail: item.detail }
      : { status: item.status === "unconfigured" ? "unconfigured" as const : "missing" as const, missing: [slug], detail: item.detail };
  };
}

export function retrieveCatalogCandidates(
  records: readonly RetrievalRecord[],
  query: RetrievalQuery,
  paths: ReadinessProbePaths,
): RetrievalCandidate[] {
  try {
    return retrieveResourceCandidates(records, query, readinessLookup(paths));
  } catch {
    return retrieveResourceCandidates(records, query);
  }
}

export function loadResourceGuide(library: string, record: RetrievalRecord): LoadedResourceGuide {
  const title = typeof record.title === "string" ? record.title : record.id;
  const guide = typeof record.guide === "string" ? record.guide : null;
  const path = localGuidePath(library, record);
  if (!path || !existsSync(path)) {
    return { id: record.id, title, guide, excerpt: "", truncated: false };
  }
  try {
    const source = readFileSync(path, "utf8").trim();
    const excerpt = source.split(/^```/m)[0]?.trim() ?? source;
    return {
      id: record.id,
      title,
      guide,
      excerpt: excerpt.slice(0, 4000),
      truncated: excerpt.length > 4000 || excerpt.length < source.length,
    };
  } catch {
    return { id: record.id, title, guide, excerpt: "", truncated: false };
  }
}
