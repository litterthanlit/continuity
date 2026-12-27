/** The plugin hooks in throwaway repos: committing does not skip the Stop gate, and failing open is announced. */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, it, type ExpectStatic } from "vitest";
import { PKG_ROOT } from "../src/paths.js";

const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
const CT = join(PKG_ROOT, "bin", "ct.mjs");
const SESSION = "session-1";
/** Node processes at once, across the concurrent cases: other test files run beside this one. */
const PROCESSES = 4;

interface Repo {
  root: string;
  tmp: string;
  env: NodeJS.ProcessEnv;
}

function dir(prefix: string) {
  const d = mkdtempSync(join(tmpdir(), prefix));
  made.push(d);
  return d;
}

/** A repo with its own TMPDIR. The outer session's git identity, git config and Claude files must not reach it. */
function throwaway(): Repo {
  const root = dir("ct-hooks-");
  const tmp = dir("ct-hooks-tmp-");
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|CLAUDE_|CT_)/.test(k)));
  Object.assign(env, { CLAUDE_PROJECT_DIR: root, CT_ROOT: root, TMPDIR: tmp, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
  return { root, tmp, env };
}

function emptyRepo(): Repo {
  const repo = throwaway();
  git(repo, ["init", "-q", "-b", "main"]);
  git(repo, ["config", "user.name", "Me"]);
  git(repo, ["config", "user.email", "me@example.com"]);
  return repo;
}

let running = 0;
const waiting: (() => void)[] = [];

/** Node in the repo, without blocking the other cases. */
async function run(repo: Repo, args: string[], input = "") {
  while (running >= PROCESSES) await new Promise<void>((next) => waiting.push(next));
  running++;
  try {
    return await new Promise<{ status: number | null; stdout: string; stderr: string }>((done, fail) => {
      const child = spawn(process.execPath, args, { cwd: repo.root, env: repo.env });
      let stdout = "";
      let stderr = "";
      child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
      child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
      child.on("error", fail);
      child.on("close", (status) => done({ status, stdout, stderr }));
      child.stdin.on("error", () => {}); // a hook may exit without reading its input
      child.stdin.end(input);
    });
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function git(repo: Repo, args: string[], env: NodeJS.ProcessEnv = {}): string {
  const r = spawnSync("git", args, { cwd: repo.root, env: { ...repo.env, ...env }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

function commit(repo: Repo, env: NodeJS.ProcessEnv = {}) {
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "work"], env);
}

async function newProject(repo: Repo, slug: string) {
  const r = await run(repo, [CT, "new", slug]);
  if (r.status !== 0) throw new Error(`ct new ${slug}: ${r.stdout}${r.stderr}`);
}

let base: Repo;
beforeAll(async () => {
  base = emptyRepo();
  writeFileSync(join(base.root, "continuity.json"), "{}\n");
  writeFileSync(join(base.root, ".gitignore"), "build/\nnode_modules\nprojects/*/.continuity/\n");
  mkdirSync(join(base.root, "node_modules", ".bin"), { recursive: true });
  symlinkSync(CT, join(base.root, "node_modules", ".bin", "ct"));
  commit(base);
  await newProject(base, "demo");
});

/** A copy of the base: a Continuity repo with one commit and an unchecked project "demo" on top. */
function continuityRepo(): Repo {
  const repo = throwaway();
  cpSync(base.root, repo.root, { recursive: true, verbatimSymlinks: true });
  cpSync(base.tmp, repo.tmp, { recursive: true }); // tsx's compile cache, so each case does not compile the CLI again
  return repo;
}

/** A passing full-check record for the current sources, without a browser. */
async function passGate(repo: Repo, slug: string) {
  const from = (p: string) => JSON.stringify(pathToFileURL(join(PKG_ROOT, p)).href);
  const code = `
    const { sourceHash } = await import(${from("src/build/hash.ts")});
    const { recordCheck } = await import(${from("src/cli/lib/store.ts")});
    recordCheck(${JSON.stringify(slug)}, sourceHash(${JSON.stringify(slug)}).combined, []);
  `;
  const r = await run(repo, ["--import", TSX, "--input-type=module", "-e", code]);
  if (r.status !== 0) throw new Error(`recording the gate: ${r.stderr}`);
}

function hook(repo: Repo, name: "session-start" | "post-edit" | "stop-gate", input: object = {}) {
  return run(repo, [join(PKG_ROOT, "plugin", "hooks", `${name}.mjs`)], JSON.stringify({ session_id: SESSION, ...input }));
}

/** The Stop hook's answer; null when it says nothing. */
async function stop(expect: ExpectStatic, repo: Repo, input: object = {}) {
  const r = await hook(repo, "stop-gate", input);
  expect(r.status).toBe(0);
  return r.stdout ? (JSON.parse(r.stdout) as { decision?: string; reason?: string; systemMessage?: string }) : null;
}

describe("Stop gate", () => {
  it.concurrent("blocks on an uncommitted, unchecked project", async ({ expect }) => {
    const out = await stop(expect, continuityRepo());
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- demo: /);
  });

  it.concurrent("still blocks once the project is committed", async ({ expect }) => {
    const repo = continuityRepo();
    expect((await hook(repo, "session-start")).status).toBe(0);
    commit(repo);
    const out = await stop(expect, repo);
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- demo: /);
  });

  it.concurrent("blocks on the first commit in a session that began on an unborn branch", async ({ expect }) => {
    const repo = continuityRepo();
    git(repo, ["checkout", "-q", "--orphan", "fresh"]);
    await hook(repo, "session-start");
    commit(repo);
    expect(git(repo, ["rev-list", "--count", "HEAD"])).toBe("1");
    expect((await stop(expect, repo))?.reason).toMatch(/- demo: /);
  });

  it.concurrent.for(["staged", "committed"])("checks both projects after a %s scene move", async (state, { expect }) => {
    const repo = continuityRepo();
    const src = join(repo.root, "projects", "demo");
    cpSync(src, join(repo.root, "projects", "other"), { recursive: true });
    writeFileSync(join(src, "scenes", "move.tsx"), "export default 1;\n");
    git(repo, ["config", "diff.renames", "true"]);
    git(repo, ["config", "status.renames", "true"]);
    commit(repo);
    await hook(repo, "post-edit", { tool_input: { file_path: join(repo.root, "notes.txt") } });
    git(repo, ["mv", "projects/demo/scenes/move.tsx", "projects/other/scenes/move.tsx"]);
    if (state === "committed") commit(repo);
    const out = await stop(expect, repo);
    expect(out?.reason).toMatch(/- demo: /);
    expect(out?.reason).toMatch(/- other: /);
  });

  it.concurrent("still blocks when only the edit hook recorded the base", async ({ expect }) => {
    const repo = continuityRepo();
    expect((await hook(repo, "post-edit", { tool_input: { file_path: join(repo.root, "notes.txt") } })).status).toBe(0);
    commit(repo);
    expect((await stop(expect, repo))?.decision).toBe("block");
  });

  it.concurrent("is quiet when the committed sources passed the gate", async ({ expect }) => {
    const repo = continuityRepo();
    await hook(repo, "session-start");
    commit(repo);
    await passGate(repo, "demo");
    expect(await stop(expect, repo)).toBeNull();
  });

  it.concurrent("is quiet about another committer's work", async ({ expect }) => {
    const repo = continuityRepo();
    await hook(repo, "session-start");
    commit(repo, { GIT_COMMITTER_EMAIL: "teammate@example.com" });
    expect(await stop(expect, repo)).toBeNull();
  });

  it.concurrent("is quiet about older commits the session only pulled in, even under its own identity", async ({ expect }) => {
    const repo = continuityRepo();
    const then = new Date(Date.now() - 2 * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
    git(repo, ["checkout", "-q", "-b", "other"]);
    commit(repo, { GIT_COMMITTER_DATE: then, GIT_AUTHOR_DATE: then });
    git(repo, ["checkout", "-q", "main"]);
    await hook(repo, "session-start");
    git(repo, ["merge", "-q", "--ff-only", "other"]);
    expect(git(repo, ["log", "-1", "--format=%ce %ct", "--", "projects/demo"])).toBe(`me@example.com ${Date.parse(then) / 1000}`);
    expect(await stop(expect, repo)).toBeNull();
  });

  it.concurrent("does not block twice in a row", async ({ expect }) => {
    expect(await stop(expect, continuityRepo(), { stop_hook_active: true })).toBeNull();
  });

  it.concurrent("blocks on a project it cannot read, and still judges the others", async ({ expect }) => {
    const repo = continuityRepo();
    await passGate(repo, "demo");
    await newProject(repo, "broken");
    mkdirSync(join(repo.root, "projects", "broken", ".continuity"), { recursive: true });
    writeFileSync(join(repo.root, "projects", "broken", ".continuity", "state.json"), '{ "iterations": [');
    const out = await stop(expect, repo);
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- broken: could not be read: /);
    expect(out?.reason).not.toMatch(/- demo: /);
  });

  it.concurrent("says so when gate-status cannot be read", async ({ expect }) => {
    const repo = continuityRepo();
    const bin = join(repo.root, "node_modules", ".bin", "ct");
    rmSync(bin);
    writeFileSync(bin, "#!/bin/sh\necho garbage\necho boom >&2\nexit 1\n");
    chmodSync(bin, 0o755);
    const out = await stop(expect, repo);
    expect(out?.decision).toBeUndefined();
    expect(out?.systemMessage).toMatch(/could not run, so nothing was verified[\s\S]*boom/);
  });

  it.concurrent("leaves a repo without Continuity alone", async ({ expect }) => {
    const repo = emptyRepo();
    writeFileSync(join(repo.root, "package.json"), "{}\n");
    commit(repo);
    for (const name of ["session-start", "post-edit", "stop-gate"] as const) {
      const r = await hook(repo, name, { tool_input: { file_path: join(repo.root, "package.json") } });
      expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    }
    expect(existsSync(join(repo.tmp, "continuity-sessions"))).toBe(false);
  });
});

describe("SessionStart version note", () => {
  const plugin: string = JSON.parse(readFileSync(join(PKG_ROOT, "plugin", ".claude-plugin", "plugin.json"), "utf8")).version;
  const npmFix = `npm i -D @litterthanlit/continuity@${plugin} && npx ct init`;
  const pluginFix = "/plugin update continuity@continuity";

  it.concurrent.for([
    ["an older ct", "0.1.0", npmFix],
    ["a newer ct", "99.0.0", pluginFix],
    ["the same version", plugin, null],
  ] as const)("with %s", async ([, installed, fix], { expect }) => {
    const repo = continuityRepo();
    const pkg = join(repo.root, "node_modules", "@litterthanlit", "continuity");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, "package.json"), JSON.stringify({ version: installed }));
    const bin = join(repo.root, "node_modules", ".bin", "ct");
    rmSync(bin);
    writeFileSync(bin, "#!/bin/sh\necho DOCTOR\n"); // the note reads files only; the real doctor would add seconds
    chmodSync(bin, 0o755);
    const { status, stdout } = await hook(repo, "session-start");
    expect(status).toBe(0);
    expect(stdout).toContain("DOCTOR");
    if (fix) {
      expect(stdout).toContain(`the plugin is ${plugin} and the installed \`ct\` is ${installed}`);
      expect(stdout.indexOf(fix)).toBeGreaterThan(-1);
      expect(stdout.indexOf(fix)).toBeLessThan(stdout.indexOf("DOCTOR"));
      expect(stdout).not.toContain(fix === npmFix ? pluginFix : npmFix);
    } else {
      expect(stdout).not.toContain("the plugin is");
      expect(stdout).not.toContain(npmFix);
      expect(stdout).not.toContain(pluginFix);
    }
  });
});

describe("ct gate-status", () => {
  it.concurrent.for([
    ["--since", ["--since=nope"]],
    ["--after", ["--since=0123456", "--after=nope"]],
  ] as const)("rejects a malformed %s as a usage error", async ([, flags], { expect }) => {
    const r = await run(continuityRepo(), [CT, "gate-status", "--json", ...flags]);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/usage: ct gate-status/);
  });
});

it("a board edit reports a mistyped beat without blocking Stop",async({expect})=>{
  const repo=continuityRepo();
  commit(repo);
  await hook(repo,"session-start");
  const dir=join(repo.root,"projects/demo/board");
  mkdirSync(dir);
  const file=join(dir,"board.json");
  writeFileSync(file,JSON.stringify({version:1,panels:[{id:"first",scene:"hook",frames:[{at:"typo",place:{}}]}]}));
  const result=await hook(repo,"post-edit",{tool_input:{file_path:file}});
  expect(result.stderr).toContain("typo");
  expect(await stop(expect,repo)).toBeNull();
});
