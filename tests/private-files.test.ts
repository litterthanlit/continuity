import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

// Keep paths.ts bound to the fixture, including when a Git hook supplies its own working directory.
const root = mkdtempSync(join(tmpdir(), "ct-private-files-"));
const previousRoot = process.env.CT_ROOT;
const folder = "projects/demo/.continuity";
const files = join(root, folder);
const reviews = join(files, "iterations/001/reviews");
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const ignore = (...lines: string[]) => writeFileSync(join(root, ".gitignore"), lines.join("\n") + "\n");
let store: typeof import("../src/cli/lib/store.js");
let score: typeof import("../src/cli/commands/iterate.js").score;

beforeAll(async () => {
  git("init", "-q");
  process.env.CT_ROOT = root;
  mkdirSync(join(root, "projects/demo"), { recursive: true });
  writeFileSync(join(root, "projects/demo/storyboard.json"), "{}");
  store = await import("../src/cli/lib/store.js");
  ({ score } = await import("../src/cli/commands/iterate.js"));
  expect(store.statePath("demo")).toBe(join(files, "state.json"));
  store.currentIteration("demo");
}, 60_000);

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
});

const save = () => score.run({
  _: ["demo"],
  flags: { intent: "4", composition: "4", typography: "4", temporal: "4", craft: "4", note: "PRIVATE NOTE", critique: "PRIVATE CRITIQUE" },
});

it.each(["state.json", "state.json.*.tmp", "iterations/001/reviews/001.md", "iterations/001/reviews/001.json", "iterations/001/reviews/.tmp-*"])(
  "an exposed %s prevents every private copy from being written",
  async (path) => {
    ignore(`${folder}/state.json*`, `${folder}/iterations/001/reviews/*`, `!${folder}/${path}`);
    const before = store.readState("demo");
    await expect(save()).rejects.toThrow("untracked and ignored");
    expect(store.readState("demo")).toEqual(before);
    expect(existsSync(reviews) ? readdirSync(reviews) : []).toEqual([]);
  },
);

it("refuses a tracked state even if the rules match, then stores private reviews after untracking", async () => {
  ignore(`${folder}/*`);
  git("add", "-f", `${folder}/state.json`);
  await expect(save()).rejects.toThrow("state.json stays private");
  git("rm", "--cached", "-q", `${folder}/state.json`);
  expect(await save()).toBe(0);
  expect(readFileSync(join(reviews, "001.json"), "utf8")).toContain("PRIVATE NOTE");
  expect(readFileSync(join(reviews, "001.md"), "utf8")).toContain("PRIVATE CRITIQUE");
  expect(git("status", "--porcelain", "--untracked-files=all")).not.toContain(".continuity/");
  ignore();
  expect(() => store.writeState("demo", store.readState("demo"))).toThrow("state.json stays private");
});

it("a verdict cannot append to an exposed or tracked log, or through another link", async () => {
  const { appendDecision } = await import("../src/cli/lib/decisions.js");
  const { linkSync } = await import("node:fs");
  const path = `${folder}/decisions.jsonl`;
  const file = join(root, path);
  const savePick = () => appendDecision("demo", {
    kind: "pick", by: "owner", words: "PRIVATE VERDICT", outcome: "b",
    options: [{ iteration: 1, hash: "a" }, { iteration: 2, hash: "b" }],
  });
  ignore();
  expect(savePick).toThrow("decisions.jsonl stays private");
  expect(existsSync(file)).toBe(false);
  ignore(`${folder}/*`, `!${path}`);
  expect(savePick).toThrow("decisions.jsonl stays private");
  writeFileSync(file, "previous\n");
  git("add", "-f", path);
  ignore(`${folder}/*`);
  expect(savePick).toThrow("decisions.jsonl stays private");
  expect(readFileSync(file, "utf8")).toBe("previous\n");
  git("rm", "--cached", "-q", path);
  const other = join(root, "other.txt");
  linkSync(file, other);
  expect(savePick).toThrow("links");
  expect(readFileSync(other, "utf8")).toBe("previous\n");
  rmSync(other);
  savePick();
  expect(readFileSync(file, "utf8")).toContain("PRIVATE VERDICT");
});

const scene = (name: string) => join(root, "projects/demo/scenes", name);
const snapshot = (n: string, name: string) => join(files, "iterations", n, "src/scenes", name);

it("copies no sources into a snapshot it then refuses to record", () => {
  ignore(`${folder}/*`);
  const state = store.readState("demo");
  state.iterations[0].note = "PRIVATE NOTE";
  store.writeState("demo", state);
  mkdirSync(join(root, "projects/demo/scenes"), { recursive: true });
  writeFileSync(scene("deleted-later.tsx"), "export default 1;\n");
  ignore();
  expect(() => store.currentIteration("demo")).toThrow("state.json stays private");
  expect(existsSync(join(files, "iterations/002"))).toBe(false);
  rmSync(scene("deleted-later.tsx"));
});

it("a snapshot left by a killed run adds no file to the next one", () => {
  ignore(`${folder}/*`);
  mkdirSync(join(files, "iterations/002/src/scenes"), { recursive: true });
  writeFileSync(snapshot("002", "stale.tsx"), "left behind");
  writeFileSync(scene("kept.tsx"), "export default 2;\n");
  expect(store.currentIteration("demo").n).toBe(2);
  expect(existsSync(snapshot("002", "kept.tsx"))).toBe(true);
  expect(existsSync(snapshot("002", "stale.tsx"))).toBe(false);
  store.restoreIteration("demo", 2);
  expect(existsSync(scene("stale.tsx"))).toBe(false);
});
