/**
 * The ct CLI as a child process with stdout on a pipe — how agents' shell tools,
 * `| jq` and CI read it.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildDir, PKG_ROOT } from "../src/paths.js";

function ct(args: string[], root = PKG_ROOT): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [join(PKG_ROOT, "bin", "ct.mjs"), ...args], { cwd: root, env: { ...process.env, CT_ROOT: root }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.resume();
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout }));
  });
}

describe("ct with stdout on a pipe", () => {
  it("prints a --json document larger than the pipe buffer whole", async () => {
    // _launch's timeline is about 260 KB; a pipe buffer is 64 KB.
    const r = await ct(["timeline", "_launch", "--json"]);
    expect(r.code).toBe(0);
    expect(Buffer.byteLength(r.stdout)).toBeGreaterThan(65536);
    expect(() => JSON.parse(r.stdout)).not.toThrow();
  });

  it("keeps its exit codes: 2 for an unknown command and for a usage error", async () => {
    expect((await ct(["no-such-command"])).code).toBe(2);
    expect((await ct(["timeline"])).code).toBe(2);
  });

  it("exits 2 on a misspelt flag, naming the one that was meant", async () => {
    const r = await ct(["lint", "_kit", "--storyboard", "--sceen", "hook"]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("unknown flag --sceen (did you mean --scene?)");
  });
});

describe("ct render", () => {
  it.each([["--quality", "draf"], ["--format", "mp5"]])("rejects invalid %s before building or recording an iteration", async (flag, value) => {
    const root = mkdtempSync(join(tmpdir(), "ct-render-args-"));
    try {
      writeFileSync(join(root, "package.json"), '{"type":"module"}');
      cpSync(join(PKG_ROOT, "templates", "project"), join(root, "projects", "demo"), { recursive: true });
      const r = await ct(["render", "demo", flag, value], root);
      expect(r.code).toBe(2);
      expect(r.stdout).toContain("usage: ct render");
      expect(r.stdout).toContain(flag);
      expect(existsSync(join(root, "build", "demo"))).toBe(false);
      expect(existsSync(join(root, "out", "demo"))).toBe(false);
      expect(existsSync(join(root, "projects", "demo", ".continuity"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("ct lint --fast", () => {
  // The edit hook runs it while a check or render may be reading the build.
  it("leaves an existing build alone", async () => {
    // _kit: no other test file writes its build directory.
    expect((await ct(["lint", "_kit"])).code).toBe(0);
    const marker = join(buildDir("_kit"), "marker");
    writeFileSync(marker, "");
    expect((await ct(["lint", "_kit", "--fast"])).code).toBe(0);
    expect(existsSync(marker)).toBe(true);
  });
});
