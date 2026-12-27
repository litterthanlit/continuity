/** `ct init` in throwaway repos: it must not drop or overwrite what is the user's. */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PKG_ROOT } from "../src/paths.js";
import { gitPath } from "../src/cli/lib/ignore-rules.js";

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

/** Which of `paths` git would leave out of `git add -A` in `root`. */
function ignored(root: string, paths: string[]): string[] {
  for (const p of paths) {
    mkdirSync(join(root, p, ".."), { recursive: true });
    writeFileSync(join(root, p), "x\n");
  }
  spawnSync("git", ["init", "-q"], { cwd: root });
  const r = spawnSync("git", ["check-ignore", "--stdin", "-z"], { cwd: root, input: paths.join("\0") + "\0", encoding: "utf8" });
  expect(r.stderr).toBe("");
  return r.stdout.split("\0").filter(Boolean);
}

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
});

describe("ct init: the .gitignore rules", () => {
  const evidence = (projects: string) => [`${projects}a/.continuity/state.json`, `${projects}a/.continuity/review.md`];
  const kept = (projects: string) => [`${projects}a/.continuity/report.md`, `${projects}a/storyboard.json`];

  it.each([
    ["a leading ./ and a trailing slash", { projectsDir: "./videos", buildDir: "./build/", outDir: "./out" }, "videos/", "build/", "out/"],
    ["a path that doubles back", { projectsDir: "media/../videos//", buildDir: "tmp/./build", outDir: "x/../dist/out/" }, "videos/", "tmp/build/", "dist/out/"],
    ["projects at the repo root", { projectsDir: ".", buildDir: "build", outDir: "out" }, "", "build/", "out/"],
  ])("match the configured folders: %s", (_, config, projects, build, out) => {
    const root = repo({ "package.json": '{ "type": "module" }\n', "continuity.json": JSON.stringify(config) });
    const r = init(root);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/\.gitignore cannot/);
    const hidden = [...evidence(projects), `${build}a/index.html`, `${out}a.mp4`];
    expect(ignored(root, [...hidden, ...kept(projects)])).toEqual(hidden);
  });

  it.each([
    ["!videos", "build[1]", "out[1]", ["build1/file", "out1/file"]],
    ["#clips", "$&{{out}}", "renders", ["renders-copy/file"]],
    ["$&{{build}}", "build", "out", ["$&build/a/.continuity/state.json"]],
  ])("treat %s and the output names as literal folder names", (projects, build, out, siblings) => {
    const config = { projectsDir: `./${projects}`, buildDir: `./${build}`, outDir: `./${out}` };
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify(config) });
    expect(init(root).status).toBe(0);
    const hidden = [...evidence(projects + "/"), `${build}/a/index.html`, `${out}/a.mp4`];
    expect(ignored(root, [...hidden, ...kept(projects + "/"), ...siblings])).toEqual(hidden);
  });

  it.skipIf(process.platform === "win32")("escapes literal wildcards and backslashes on POSIX", () => {
    const config = { projectsDir: "a*b?", buildDir: "my\\build", outDir: "out?" };
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify(config) });
    expect(init(root).status).toBe(0);
    const hidden = [...evidence("a*b?/"), "my\\build/a/index.html", "out?/a.mp4"];
    const visible = [...kept("a*b?/"), ...evidence("aXXb1/"), "my/build/file", "out1/file"];
    expect(ignored(root, [...hidden, ...visible])).toEqual(hidden);
  });

  it("converts Windows separators before escaping Git patterns", () => {
    const folder = gitPath("media\\out[1]", "\\");
    const root = repo({ ".gitignore": `/${folder}/\n` });
    expect(ignored(root, ["media/out[1]/file", "media/out1/file"])).toEqual(["media/out[1]/file"]);
  });

  it.each([["projectsDir", "\n"], ["buildDir", "\r"], ["outDir", "\r\n"]])("rejects line breaks in %s before any writes", (key, newline) => {
    const config = { [key]: `bad${newline}*/../output` };
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify(config), ".gitignore": "mine\n" });
    const r = init(root);
    expect(r.status).toBe(2);
    expect(r.stdout).toContain(key);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe("mine\n");
    expect(existsSync(join(root, "projects"))).toBe(false);
    expect(existsSync(join(root, "output"))).toBe(false);
  });

  it("omits outputs equal to or above the projects folder after normalization", () => {
    const config = { projectsDir: "./media/videos", buildDir: "./media/videos/build/..", outDir: "media" };
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify(config) });
    const r = init(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/buildDir .*\.gitignore cannot cover it/);
    expect(r.stdout).toMatch(/outDir .*\.gitignore cannot cover it/);
    const hidden = evidence("media/videos/");
    expect(ignored(root, [...hidden, ...kept("media/videos/"), "media/readme.txt"])).toEqual(hidden);
  });

  it("keeps output subfolders and distinct prefixes", () => {
    const config = { projectsDir: "videos", buildDir: "videos/build", outDir: "video" };
    const root = repo({ "package.json": "{}\n", "continuity.json": JSON.stringify(config) });
    const r = init(root);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/\.gitignore cannot/);
    const hidden = [...evidence("videos/"), "videos/build/frame.png", "video/a.mp4"];
    expect(ignored(root, [...hidden, ...kept("videos/")])).toEqual(hidden);
  });

  it("are repaired by running init again when an older init wrote them with ./", () => {
    const old = "node_modules/\n\n# continuity:begin\n/./build//\n/./out/\n./videos/*/.continuity/*\n!./videos/*/.continuity/report.md\n# continuity:end\n\n*.log\n";
    const root = repo({ "package.json": "{}\n", "continuity.json": '{ "projectsDir": "./videos", "buildDir": "./build/", "outDir": "./out" }\n', ".gitignore": old });
    expect(init(root).status).toBe(0);
    const hidden = [...evidence("videos/"), "build/a/index.html", "out/a.mp4", "mine.log"];
    expect(ignored(root, [...hidden, ...kept("videos/")])).toEqual(hidden);
    const repaired = readFileSync(join(root, ".gitignore"), "utf8");
    expect(repaired).not.toContain("./videos");
    expect(repaired).toMatch(/^node_modules\/\n\n# continuity:begin\n[^]*# continuity:end\n\n\*\.log\n$/);
    init(root);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).toBe(repaired);
  });

  it("warn about a folder outside the repo, and still cover the others", () => {
    const base = repo({ "repo/package.json": "{}\n", "repo/continuity.json": '{ "projectsDir": "../videos", "buildDir": "./build", "outDir": "../renders" }\n' });
    const root = join(base, "repo");
    const r = init(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/projectsDir "\.\.\/videos" is outside .*\.gitignore cannot cover it.*review notes/);
    expect(r.stdout).toMatch(/outDir "\.\.\/renders" is outside .*\.gitignore cannot cover it/);
    expect(r.stdout).not.toMatch(/buildDir .*cannot/);
    expect(ignored(root, ["build/a/index.html"])).toEqual(["build/a/index.html"]);
    expect(readFileSync(join(root, ".gitignore"), "utf8")).not.toMatch(/\.\.|\.continuity|\{\{/);
  });

  it("warn when builds go straight into the repo root, which no rule can ignore", () => {
    const root = repo({ "package.json": "{}\n", "continuity.json": '{ "buildDir": "." }\n' });
    const r = init(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/buildDir "\." is the repo root.*\.gitignore cannot/);
    expect(ignored(root, ["src/mine.ts", "out/a.mp4"])).toEqual(["out/a.mp4"]);
  });
});
