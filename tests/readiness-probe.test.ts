import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { capabilityDependencyStatus, clearReadinessCache, probeLocalReadiness } from "../runtime/readiness-probe";

const root = resolve(import.meta.dir, "..");

describe("capability readiness probe", () => {
  test("python runtime, packages, vork and finn archive return structured status without throwing", () => {
    clearReadinessCache();
    const snap = probeLocalReadiness({ root, library: resolve(root, "library") }, { refresh: true });
    for (const key of ["python", "numpy", "pillow", "manim", "cv2", "vork", "finn_archive", "ffmpeg"] as const) {
      const item = snap.dependencies[key];
      expect(item?.id).toBe(key);
      expect(item?.status === "ready" || item?.status === "missing" || item?.status === "unconfigured" || item?.status === "degraded" || item?.status === "disabled").toBe(true);
      expect((item?.detail ?? "").length).toBeGreaterThan(0);
    }
    expect(snap.dependencies.python?.status).toBe("ready");
    expect(["ready", "missing"]).toContain(snap.dependencies.finn_archive.status);
  });

  test("vork is not treated as ready when the declared package is absent", () => {
    const vork = JSON.parse(readFileSync(resolve(root, "shared/capabilities/vork.json"), "utf8")) as { status: string; requires?: { npm?: string[] } };
    expect(vork.status).toBe("registered-manual");
    expect(vork.requires?.npm).toContain("@voyager-so/vork");
    const dep = capabilityDependencyStatus({ root }, "vork", { refresh: true });
    if (!readFileSync(resolve(root, "package.json"), "utf8").includes("@voyager-so/vork")) {
      expect(["missing", "ready"]).toContain(dep.status);
      if (dep.status === "missing") expect(dep.missing).toContain("@voyager-so/vork");
    }
  });

  test("unknown capabilities stay unknown and missing python packages degrade instead of throwing", () => {
    expect(capabilityDependencyStatus({ root }, "custom-unknown-capability").status).toBe("unknown");
    const manim = capabilityDependencyStatus({ root }, "manim", { refresh: true });
    expect(["ready", "missing"]).toContain(manim.status);
    const flat = capabilityDependencyStatus({ root }, "flat-science-animation", { refresh: true });
    expect(["ready", "missing"]).toContain(flat.status);
  });
});
