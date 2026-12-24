/** The plugin hooks in throwaway repos: committing does not skip the Stop gate, and failing open is announced. */
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { PKG_ROOT } from "../src/paths.js";

const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const TSX = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
const CT = join(PKG_ROOT, "bin", "ct.mjs");
const SESSION = "session-1";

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

/** The outer session's git identity, git config and Claude files must not reach the repo under test. */
function emptyRepo(): Repo {
  const root = dir("ct-hooks-");
  const tmp = dir("ct-hooks-tmp-");
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|CLAUDE_|CT_)/.test(k)));
  Object.assign(env, { CLAUDE_PROJECT_DIR: root, CT_ROOT: root, TMPDIR: tmp, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
  const repo = { root, tmp, env };
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "Me");
  git(repo, "config", "user.email", "me@example.com");
  return repo;
}

function run(repo: Repo, args: string[], input = "") {
  return spawnSync(process.execPath, args, { cwd: repo.root, env: repo.env, input, encoding: "utf8" });
}

function git(repo: Repo, ...args: string[]) {
  const r = spawnSync("git", args, { cwd: repo.root, env: repo.env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}

function commit(repo: Repo, ...config: string[]) {
  git(repo, "add", "-A");
  git(repo, ...config, "commit", "-q", "-m", "work");
}

function newProject(repo: Repo, slug: string) {
  const r = run(repo, [CT, "new", slug]);
  if (r.status !== 0) throw new Error(`ct new ${slug}: ${r.stdout}${r.stderr}`);
}

/** A Continuity repo with one committed base and an unchecked project "demo" on top. */
function continuityRepo(): Repo {
  const repo = emptyRepo();
  writeFileSync(join(repo.root, "continuity.json"), "{}\n");
  writeFileSync(join(repo.root, ".gitignore"), "build/\nnode_modules\nprojects/*/.continuity/\n");
  mkdirSync(join(repo.root, "node_modules", ".bin"), { recursive: true });
  symlinkSync(CT, join(repo.root, "node_modules", ".bin", "ct"));
  commit(repo);
  newProject(repo, "demo");
  return repo;
}

/** A passing full-check record for the current sources, without a browser. */
function passGate(repo: Repo, slug: string) {
  const from = (p: string) => JSON.stringify(pathToFileURL(join(PKG_ROOT, p)).href);
  const code = `
    const { sourceHash } = await import(${from("src/build/hash.ts")});
    const { recordCheck } = await import(${from("src/cli/lib/store.ts")});
    recordCheck(${JSON.stringify(slug)}, sourceHash(${JSON.stringify(slug)}).combined, []);
  `;
  const r = run(repo, ["--import", TSX, "--input-type=module", "-e", code]);
  if (r.status !== 0) throw new Error(`recording the gate: ${r.stderr}`);
}

function hook(repo: Repo, name: "session-start" | "post-edit" | "stop-gate", input: object = {}) {
  return run(repo, [join(PKG_ROOT, "plugin", "hooks", `${name}.mjs`)], JSON.stringify({ session_id: SESSION, ...input }));
}

/** The Stop hook's answer; null when it says nothing. */
function stop(repo: Repo, input: object = {}) {
  const r = hook(repo, "stop-gate", input);
  expect(r.status).toBe(0);
  return r.stdout ? (JSON.parse(r.stdout) as { decision?: string; reason?: string; systemMessage?: string }) : null;
}

describe("Stop gate", () => {
  it("blocks on an uncommitted, unchecked project", () => {
    const out = stop(continuityRepo());
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- demo: /);
  });

  it("still blocks once the project is committed", () => {
    const repo = continuityRepo();
    expect(hook(repo, "session-start").status).toBe(0);
    commit(repo);
    const out = stop(repo);
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- demo: /);
  });

  it("still blocks when only the edit hook recorded the base", () => {
    const repo = continuityRepo();
    expect(hook(repo, "post-edit", { tool_input: { file_path: join(repo.root, "notes.txt") } }).status).toBe(0);
    commit(repo);
    expect(stop(repo)?.decision).toBe("block");
  });

  it("is quiet when the committed sources passed the gate", () => {
    const repo = continuityRepo();
    hook(repo, "session-start");
    commit(repo);
    passGate(repo, "demo");
    expect(stop(repo)).toBeNull();
  });

  it("is quiet about another committer's work", () => {
    const repo = continuityRepo();
    hook(repo, "session-start");
    repo.env.GIT_COMMITTER_EMAIL = "teammate@example.com";
    commit(repo);
    delete repo.env.GIT_COMMITTER_EMAIL;
    expect(stop(repo)).toBeNull();
  });

  it("does not block twice in a row", () => {
    expect(stop(continuityRepo(), { stop_hook_active: true })).toBeNull();
  });

  it("blocks on a project it cannot read, and still judges the others", () => {
    const repo = continuityRepo();
    passGate(repo, "demo");
    newProject(repo, "broken");
    mkdirSync(join(repo.root, "projects", "broken", ".continuity"), { recursive: true });
    writeFileSync(join(repo.root, "projects", "broken", ".continuity", "state.json"), '{ "iterations": [');
    const out = stop(repo);
    expect(out?.decision).toBe("block");
    expect(out?.reason).toMatch(/- broken: could not be read: /);
    expect(out?.reason).not.toMatch(/- demo: /);
  });

  it("says so when gate-status cannot be read", () => {
    const repo = continuityRepo();
    const bin = join(repo.root, "node_modules", ".bin", "ct");
    rmSync(bin);
    writeFileSync(bin, "#!/bin/sh\necho garbage\necho boom >&2\nexit 1\n");
    chmodSync(bin, 0o755);
    const out = stop(repo);
    expect(out?.decision).toBeUndefined();
    expect(out?.systemMessage).toMatch(/could not run, so nothing was verified[\s\S]*boom/);
  });

  it("leaves a repo without Continuity alone", () => {
    const repo = emptyRepo();
    writeFileSync(join(repo.root, "package.json"), "{}\n");
    commit(repo);
    for (const name of ["session-start", "post-edit", "stop-gate"] as const) {
      const r = hook(repo, name, { tool_input: { file_path: join(repo.root, "package.json") } });
      expect([r.status, r.stdout, r.stderr]).toEqual([0, "", ""]);
    }
    expect(existsSync(join(repo.tmp, "continuity-sessions"))).toBe(false);
  });
});
