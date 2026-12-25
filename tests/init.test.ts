/** `ct init` in throwaway repos: it must not drop or overwrite what is the user's. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PKG_ROOT } from "../src/paths.js";

const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "ct-init-"));
  made.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
const init = (root: string, ...args: string[]) => spawnSync(process.execPath, [join(PKG_ROOT, "bin", "ct.mjs"), "init", ...args], { cwd: root, env: { ...process.env, CT_ROOT: root }, encoding: "utf8" });

describe("ct init", () => {
  it("refuses a managed block whose end marker is gone, and leaves the file alone", () => {
    const claude = "# Mine\n\n<!-- continuity:begin (managed by `npx ct init`) -->\nold block\n\n## My own notes below\nkeep me\n";
    const root = repo({ "package.json": '{ "type": "module" }\n', "CLAUDE.md": claude });
    const r = init(root);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/without "<!-- continuity:end -->"/);
    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe(claude);
  });

  it("refuses to replace a package.json that the projects dir already has", () => {
    const pkg = '{\n  "name": "videos",\n  "scripts": { "build": "tsc" }\n}\n';
    const root = repo({ "package.json": "{}\n", "continuity.json": '{ "projectsDir": "videos" }\n', "videos/package.json": pkg });
    const r = init(root);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/is not an ES module package/);
    expect(readFileSync(join(root, "videos", "package.json"), "utf8")).toBe(pkg);
  });

  it("still sets up a plain repo", () => {
    const root = repo({ "package.json": "{}\n" });
    const r = init(root);
    expect(r.status).toBe(0);
    expect(JSON.parse(readFileSync(join(root, "projects", "package.json"), "utf8"))).toEqual({ type: "module" });
    expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toMatch(/continuity:end/);
  });

  it.each(["--no-claude=true", "--no-claude=1", "--claude=0"])("leaves Claude's files alone with %s", (flag) => {
    const root = repo({ "package.json": "{}\n" });
    expect(init(root, flag).status).toBe(0);
    expect(existsSync(join(root, "projects", "package.json"))).toBe(true);
    expect(existsSync(join(root, "CLAUDE.md"))).toBe(false);
    expect(existsSync(join(root, ".claude", "settings.json"))).toBe(false);
  });

  /** What Git, with no personal excludes, says of a path. */
  const ignored = (root: string, path: string) => {
    const r = spawnSync("git", ["check-ignore", "-q", "--", path], { cwd: root, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", XDG_CONFIG_HOME: join(root, ".none") } });
    expect([0, 1], path).toContain(r.status);
    return r.status === 0;
  };

  function expectRules(root: string, projects: string, build: string, out: string) {
    for (const path of [`${projects}/demo/.continuity/review.md`, `${projects}/demo/.continuity/state.json`, `${build}/x.html`, `${out}/x.mp4`]) {
      expect(ignored(root, path), path).toBe(true);
    }
    expect(ignored(root, `${projects}/demo/.continuity/report.md`)).toBe(false);
  }

  it.each([
    ["a leading ./", () => ({ projectsDir: "./videos", buildDir: "./work/build", outDir: "./work/out" })],
    ["a trailing slash", () => ({ projectsDir: "videos/", buildDir: "work/build/", outDir: "work/out/" })],
    ["an absolute path inside the repo", (root: string) => ({ projectsDir: join(root, "videos"), buildDir: join(root, "work", "build"), outDir: join(root, "work", "out") })],
  ])("writes rules Git can match for folders set with %s", (_, config) => {
    const root = repo({ "package.json": "{}\n" });
    expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
    writeFileSync(join(root, "continuity.json"), JSON.stringify(config(root)));
    expect(init(root, "--no-claude").status).toBe(0);
    expectRules(root, "videos", "work/build", "work/out");
  });

  it("repairs the broken lines of an earlier run, once, and leaves the user's own", () => {
    const broken = "# continuity:begin\n/./work/build/\n/./work/out/\n./videos/*/.continuity/*\n!./videos/*/.continuity/report.md\n# continuity:end";
    const root = repo({ "package.json": "{}\n", "continuity.json": '{ "projectsDir": "./videos", "buildDir": "./work/build", "outDir": "./work/out" }\n', ".gitignore": `mine/\n${broken}\n./also-mine\n` });
    expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
    expect(init(root, "--no-claude").status).toBe(0);
    const once = readFileSync(join(root, ".gitignore"), "utf8");
    expect(once.startsWith("mine/\n# continuity:begin\n")).toBe(true);
    expect(once.endsWith("# continuity:end\n./also-mine\n")).toBe(true);
    expect(once.match(/continuity:begin/g)).toHaveLength(1);
    expect(once).not.toMatch(/^[!/]*\.\/(videos|work)/m);
    expectRules(root, "videos", "work/build", "work/out");
    expect(init(root, "--no-claude").status).toBe(0);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(once);
  });

  it("writes no rule for a folder outside the repo, and says so", () => {
    const outside = repo({});
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify({ projectsDir: join(outside, "videos"), outDir: "../renders-elsewhere" }) });
    made.push(join(root, "..", "renders-elsewhere"));
    const r = init(root, "--no-claude");
    expect(r.status).toBe(0);
    const text = readFileSync(join(root, ".gitignore"), "utf8");
    expect(text).not.toContain("..");
    expect(text).not.toContain("videos");
    expect(text).toContain("\n/build/\n");
    expect(r.stdout).toContain(`no .gitignore rules for ${join(outside, "videos")}, `);
    expect(r.stdout).toContain("outside this repo");
  });

  it("handles a projects dir that is the repo itself", () => {
    const root = repo({ "package.json": '{ "type": "module" }\n', "continuity.json": '{ "projectsDir": "." }\n' });
    expect(spawnSync("git", ["init", "-q"], { cwd: root }).status).toBe(0);
    expect(init(root, "--no-claude").status).toBe(0);
    expect(ignored(root, "demo/.continuity/review.md")).toBe(true);
    expect(ignored(root, "demo/.continuity/report.md")).toBe(false);
  });
});
