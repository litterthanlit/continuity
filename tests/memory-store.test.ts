import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { memoryHome, readMemory, updateMemory, type Proposal } from "../src/cli/lib/memory-store.js";
import { PKG_ROOT } from "../src/paths.js";

const root = mkdtempSync(join(realpathSync(tmpdir()), "ct-memory-store-"));
let home: string, file: string;
beforeEach(() => {
  home = join(root, randomUUID());
  file = join(home, "memory.json");
  vi.stubEnv("CT_MEMORY_HOME", home);
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(root, { force: true, recursive: true }));

const now = "2026-01-30T00:00:00.000Z";
const project = "a".repeat(64);
const make = (n = 1): Proposal => ({
  id: "p-" + String(n).padStart(32, "0"), project, scope: { kind: "brand", id: "ledgerly" },
  statement: "Keep the number visible.", tags: ["dashboard"], exception: "Short teasers",
  evidenceId: "d1", evidenceHash: "e".repeat(64), createdAt: now,
});

it("reads without creating a store and publishes one private plain JSON file", () => {
  expect(memoryHome()).toBe(home);
  expect(readMemory()).toEqual({ version: 1, brands: {}, proposals: [], preferences: [] });
  expect(existsSync(home)).toBe(false);
  const count = updateMemory(db => {
    db.brands[project] = "ledgerly";
    db.preferences.push({ ...make(2), statement: 'Try "it: works" on mute.', scope: { kind: "personal" }, evidenceId: "import", approvedAt: now });
    return db.proposals.push(make());
  });
  expect(count).toBe(1);
  expect(readMemory()).toEqual(JSON.parse(readFileSync(file, "utf8")));
  expect(readMemory().proposals).toEqual([make()]);
  expect(readdirSync(home)).toEqual(["memory.json"]);
  if (process.platform !== "win32") {
    expect(statSync(home).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  }
});

it("leaves approved data untouched when a change fails, breaks schema or reuses an ID", () => {
  updateMemory(db => db.preferences.push({ ...make(), approvedAt: now }));
  const original = readFileSync(file);
  expect(() => updateMemory(db => { db.preferences = []; throw Error("cancel"); })).toThrow("cancel");
  expect(() => updateMemory(db => db.proposals.push(make()))).toThrow(/duplicate/i);
  for (const patch of [
    { tags: ["art", "art"] }, { tags: ["a", "b", "c", "d", "e", "f"] }, { scope: { kind: "brand", id: "../escape" } },
    { scope: { kind: "personal", id: "ledgerly" } }, { evidenceId: "import" }, { evidenceHash: "not-an-id" },
    { statement: " " }, { statement: "a".repeat(241) }, { statement: "two\nlines" }, { exception: "a\u202eb" },
    { approvedAt: now }, { createdAt: "yesterday" },
  ]) {
    expect(() => updateMemory(db => db.proposals.push({ ...make(2), ...patch } as Proposal))).toThrow(/invalid/i);
  }
  expect(readFileSync(file)).toEqual(original);
  expect(readdirSync(home)).toEqual(["memory.json"]);
});

it("limits pending proposals per project, without counting active preferences", () => {
  updateMemory(db => {
    db.preferences.push({ ...make(1), approvedAt: now });
    db.proposals.push(make(2), make(3), make(4), { ...make(5), project: "b".repeat(64) });
  });
  expect(() => updateMemory(db => db.proposals.push(make(6)))).toThrow(/three/);
  expect(readMemory().proposals).toHaveLength(4);
});

it("does not print or overwrite private words on malformed, damaged or newer data", () => {
  mkdirSync(home, { mode: 0o700 });
  for (const content of [
    '{"secret words":', '{"version":2,"brands":{},"proposals":[],"preferences":[],"secret words":0}',
    '{"version":1,"brands":{"__proto__":"secret words"},"proposals":[],"preferences":[]}',
    `{"version":1,"brands":{"${project}":"ledgerly","\\u0061${project.slice(1)}":"other"},"proposals":[],"preferences":[]}`,
    Buffer.from([0xff, 0x7b, 0x7d]),
  ]) {
    writeFileSync(file, content, { mode: 0o600 });
    expect(readMemory).toThrow(/memory.json/);
    expect(() => updateMemory(() => {})).toThrow(/^((?!secret words).)*memory\.json/);
    expect(readFileSync(file)).toEqual(Buffer.from(content));
  }
});

it("refuses relative, workspace, repository and linked destinations", () => {
  const other = join(root, "other-repo");
  mkdirSync(join(other, ".git"), { recursive: true });
  writeFileSync(join(other, ".git", "HEAD"), "ref: refs/heads/main\n");
  symlinkSync(root, home, "dir");
  for (const candidate of ["relative", join(PKG_ROOT, "forbidden"), join(other, "private"), join(home, "private")]) {
    vi.stubEnv("CT_MEMORY_HOME", candidate);
    expect(readMemory).toThrow();
    expect(() => updateMemory(() => {})).toThrow();
  }
  expect(existsSync(join(other, "private"))).toBe(false);
});

it("never follows file links or reads an open database", () => {
  updateMemory(db => db.proposals.push(make()));
  const alias = join(root, "alias");
  linkSync(file, alias);
  expect(readMemory).toThrow(/links/);
  rmSync(file);
  symlinkSync(alias, file);
  expect(() => updateMemory(() => {})).toThrow(/links/);
  if (process.platform !== "win32") {
    rmSync(file);
    writeFileSync(file, readFileSync(alias));
    chmodSync(file, 0o644);
    expect(readMemory).toThrow(/permissions/);
    chmodSync(home, 0o755);
    expect(() => updateMemory(() => {})).toThrow(/permissions/);
  }
});

// Each CLI process initializes its own paths once, using its own CT_ROOT.
function subprocess(workspace: string, code: string) {
  return promisify(execFile)(process.execPath, ["--import", "tsx", "--input-type=module", "-e",
    'import {ensureMemoryProject, memoryProjectKey, updateMemory} from "./src/cli/lib/memory-store.ts";\n' + code,
  ], { cwd: PKG_ROOT, env: { ...process.env, CT_ROOT: workspace } });
}

it("binds a brand to one real project, even with identical slugs in two workspaces", async () => {
  const workspaces = [join(root, "one"), join(root, "two")];
  for (const ws of workspaces) mkdirSync(join(ws, "projects", "demo"), { recursive: true });
  const get = (ws: string, slug = "demo") => subprocess(ws, `console.log(memoryProjectKey(${JSON.stringify(slug)}))`);
  const [a, b] = await Promise.all(workspaces.map(ws => get(ws)));
  expect(a.stdout.trim()).toMatch(/^[a-f0-9]{64}$/);
  expect(a.stdout).not.toBe(b.stdout);
  const [left, right] = workspaces;
  const alias = join(root, "symlink");
  symlinkSync(right, alias, "dir");
  await expect(get(alias)).rejects.toThrow();
  symlinkSync(join(right, "projects", "demo"), join(left, "projects", "other"), "dir");
  await expect(get(left, "other")).rejects.toThrow();
  await expect(get(left, "../projects/demo")).rejects.toThrow();
  writeFileSync(join(left, "continuity.json"), '{"projectsDir":"../two/projects"}');
  await expect(get(left)).rejects.toThrow();
});

it("keeps lookup read-only and gives a replacement project a new identity outside the render inputs", async () => {
  const ws = join(root, "reused");
  const dir = join(ws, "projects", "demo");
  const state = join(dir, ".continuity");
  const marker = join(state, "memory-project-id");
  mkdirSync(dir, { recursive: true });
  const lookup = async () => (await subprocess(ws, 'console.log(memoryProjectKey("demo"))')).stdout.trim();
  const fresh = await lookup();
  expect(existsSync(state)).toBe(false);
  const bind = `import {sourceHash} from "./src/build/hash.ts";
    const before = sourceHash("demo").combined;
    updateMemory(db => {
      ensureMemoryProject("demo");
      db.brands[memoryProjectKey("demo")] = "ledgerly";
    });
    if (sourceHash("demo").combined !== before) throw Error("Render identity changed");`;
  await subprocess(ws, bind);
  const nonce = readFileSync(marker, "utf8");
  expect(nonce).toMatch(/^[a-f0-9]{32}$/);
  if (process.platform !== "win32") expect(statSync(marker).mode & 0o777).toBe(0o600);
  const key = await lookup();
  expect(key).not.toBe(fresh);
  expect(readMemory().brands[key]).toBe("ledgerly");
  writeFileSync(join(dir, "storyboard.json"), "{}");
  await subprocess(ws, bind);
  expect(await lookup()).toBe(key);

  rmSync(dir, { recursive: true });
  mkdirSync(dir);
  expect(await lookup()).toBe(fresh);
  expect(readMemory().brands[fresh]).toBeUndefined();
  expect(existsSync(state)).toBe(false);
  await subprocess(ws, 'updateMemory(() => ensureMemoryProject("demo"))');
  expect(readFileSync(marker, "utf8")).not.toBe(nonce);
  const replacement = await lookup();
  expect(replacement).not.toBe(key);
  expect(readMemory().brands[replacement]).toBeUndefined();
});

it("refuses shared, linked and malformed project IDs on writes and reads", async () => {
  const ws = join(root, "marker");
  const dir = join(ws, "projects", "demo");
  const state = join(dir, ".continuity");
  const marker = join(state, "memory-project-id");
  const create = () => subprocess(ws, 'updateMemory(() => ensureMemoryProject("demo"))');
  const lookup = () => subprocess(ws, 'memoryProjectKey("demo")');
  mkdirSync(dir, { recursive: true });
  symlinkSync(root, state, "dir");
  await expect(create()).rejects.toThrow(/real .continuity/);
  await expect(lookup()).rejects.toThrow(/real .continuity/);
  rmSync(state);
  await promisify(execFile)("git", ["init", "-q"], { cwd: ws });
  await expect(create()).rejects.toThrow(/ignored/);
  expect(existsSync(marker)).toBe(false);
  writeFileSync(join(ws, ".gitignore"), "projects/*/.continuity/*\n");
  const other = join(root, "outside-id");
  writeFileSync(other, "a".repeat(32), { mode: 0o600 });
  symlinkSync(other, marker);
  await expect(create()).rejects.toThrow(/links/);
  rmSync(marker);
  linkSync(other, marker);
  await expect(lookup()).rejects.toThrow(/links/);
  rmSync(marker);
  writeFileSync(marker, "not a nonce", { mode: 0o600 });
  await expect(create()).rejects.toThrow(/Invalid private memory-project-id/);
  expect(readFileSync(marker, "utf8")).toBe("not a nonce");
  writeFileSync(marker, "a".repeat(32));
  await promisify(execFile)("git", ["add", "-f", "--", marker], { cwd: ws });
  await expect(lookup()).rejects.toThrow(/untracked/);
});

it("serializes concurrent writers to a shared store across workspaces", async () => {
  const keys = ["b".repeat(64), "c".repeat(64)];
  await Promise.all(keys.map(key => {
    const ws = join(root, key);
    mkdirSync(ws);
    return subprocess(ws, `updateMemory(db => {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
      db.brands["${key}"] = "ledgerly";
    })`);
  }));
  expect(Object.keys(readMemory().brands).sort()).toEqual(keys);
  expect(readdirSync(home)).toEqual(["memory.json"]);
});
