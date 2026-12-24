/** `ct check`'s browser gate fails closed: a report that is not a completed audit is an error, never zero findings. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildProject } from "../src/build/build.js";
import { auditFailure, hfCheck } from "../src/cli/lib/check.js";

const section = (findings: unknown[] = []) => ({ ok: findings.length === 0, findings });
const completed = () => ({ ok: true, browserSkipped: false, runtime: section(), layout: section(), motion: section(), contrast: section() });

describe("auditFailure", () => {
  it("rejects HyperFrames' error envelope and repeats its error", () => {
    expect(auditFailure({ ok: false, error: "Command failed", _meta: {} })).toContain("Command failed");
  });

  it("names the section a report is missing", () => {
    const report: Record<string, unknown> = completed();
    delete report.contrast;
    expect(auditFailure(report)).toContain("contrast");
  });

  it("accepts a completed audit that found defects", () => {
    expect(auditFailure({ ...completed(), ok: false, layout: section([{ code: "content_overlap" }]) })).toBeUndefined();
  });

  it("leaves a skipped browser to the browser-skipped finding", () => {
    expect(auditFailure({ ...completed(), ok: false, browserSkipped: true })).toBeUndefined();
  });

  it("rejects what is not an object", () => {
    expect(auditFailure(null)).toBeTypeOf("string");
  });
});

describe("hfCheck", () => {
  it("reports a build that lost its index.html as a crashed check", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "ct-hf-check-"));
    try {
      const build = await buildProject("_smoke", { outDir: join(tmp, "_smoke") });
      rmSync(join(build.dir, "index.html"));
      const { findings } = await hfCheck(build);
      expect(findings.map((f) => [f.rule, f.severity])).toEqual([["check-crashed", "error"]]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
