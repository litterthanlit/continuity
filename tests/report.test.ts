/**
 * `ct report` against a throwaway git repo. report.md is committed, so no private word may reach it.
 * The work root is fixed when src/paths.ts is first imported, so CT_ROOT is set before the store is
 * imported: do not add a static import of anything under src/ that reaches paths.ts.
 */
import { execFileSync } from "node:child_process";
import { existsSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const MARKERS = {
  note: "ZZ-NOTE",
  verdict: "ZZ-VERDICT",
  justification: "ZZ-JUSTIFICATION",
  critique: "ZZ-CRITIQUE",
  direction: "ZZ-DIRECTION",
};

let root: string;
let store: typeof import("../src/cli/lib/store.js");
let shared: typeof import("../src/cli/lib/report.js");
let review: typeof import("../src/cli/lib/review.js");
const previousRoot = process.env.CT_ROOT;
let result: { markdown: string; file: string; privateFile: string };

const project = (...p: string[]) => join(root, "projects", "demo", ...p);
const state = (name: string) => readFileSync(project(".continuity", name), "utf8");
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });

/** Give the current iteration a reviewed, released render, so the release line is printed. */
function release(justification: string) {
  const { n, dir, record } = store.currentIteration("demo");
  const video = join(dir, "render.mp4");
  writeFileSync(video, "not really a video");
  const digest = review.digest(video);
  const editorial = review.editorialHash("demo");
  writeFileSync(join(dir, "review.json"), JSON.stringify({ hash: record.hash, editorial, video: "render.mp4", digest, audio: { present: false } }));
  store.updateIteration("demo", n, {
    render: { file: relative(root, video), draft: false, at: "2026-01-01T00:00:00Z", digest },
    release: { digest, editorial, at: "2026-01-02T00:00:00Z", justification },
  });
  return { n, dir };
}

function report(env: NodeJS.ProcessEnv = {}) {
  const out = `${root}.json`; // beside the workspace, which one test takes out of Git
  execFileSync(process.execPath, [join(pkg, "bin", "ct.mjs"), "report", "demo"], {
    cwd: root,
    env: { ...process.env, CT_ROOT: root, CT_RESULT_FILE: out, ...env },
    stdio: "pipe",
    encoding: "utf8",
  });
  result = JSON.parse(readFileSync(out, "utf8"));
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "ct-report-"));
  writeFileSync(join(root, "continuity.json"), "{}");
  mkdirSync(project("scenes"), { recursive: true });
  writeFileSync(join(root, "projects", "package.json"), '{ "type": "module" }');
  for (const f of ["brief.md", "storyboard.json", "scenes/hook.tsx"]) writeFileSync(project(f), readFileSync(join(pkg, "templates", "project", f)));
  writeFileSync(project("direction.json"), JSON.stringify({ profile: "cinematic", reason: MARKERS.direction, hook: "A question", action: "One press", payoff: "Done" }));
  const ignore = readFileSync(join(pkg, "templates", "init", "gitignore"), "utf8")
    .replaceAll("{{projects}}", "projects")
    .replaceAll("{{build}}", "build")
    .replaceAll("{{out}}", "out");
  writeFileSync(join(root, ".gitignore"), ignore);
  git("init", "-q");

  process.env.CT_ROOT = root;
  const paths = await import("../src/paths.js");
  expect(paths.PROJECTS_DIR).toBe(join(root, "projects"));
  store = await import("../src/cli/lib/store.js");
  review = await import("../src/cli/lib/review.js");

  shared = await import("../src/cli/lib/report.js");

  const { n, dir } = release(`client said\n## ${MARKERS.justification}`);
  writeFileSync(join(dir, "critique.md"), `# Critique\n\n${MARKERS.critique}\n`);
  store.writeFindings(dir, "findings.json", [{ source: "lint", rule: "read-time", severity: "warning", scene: "hook", message: "short hold" }]);
  store.updateIteration("demo", n, {
    gate: { ok: true, errors: 0, warnings: 1, at: "2026-01-01T00:00:00Z" },
    scores: { intent: 4, composition: 4, typography: 5, temporal: 4, craft: 4, mean: 4.2 },
    note: `client said\n## ${MARKERS.note}`,
    // A field this version knows nothing about stays private.
    secretLater: "ZZ-FUTURE",
  } as Partial<import("../src/cli/lib/store.js").IterationRecord>);
  const s = store.readState("demo");
  s.verdicts.push({ a: 0, b: n, winner: n, reason: MARKERS.verdict, at: "2026-01-02T00:00:00Z" });
  s.best = n;
  store.writeState("demo", s);
  report();
}, 60_000);

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
  rmSync(`${root}.json`, { force: true });
});

describe("ct report", () => {
  it("no private word reaches the shared report", () => {
    const added = [...git("add", "-An").matchAll(/^add '(.+)'$/gm)].map((m) => m[1]);
    expect(added).toContain("projects/demo/.continuity/report.md");
    const markers = [...Object.values(MARKERS), "ZZ-FUTURE"];
    for (const file of added.filter((f) => f !== "projects/demo/direction.json")) {
      const text = readFileSync(join(root, file), "utf8");
      for (const marker of markers) expect(text, `${marker} in ${file}`).not.toContain(marker);
    }
    for (const marker of markers) expect(JSON.stringify(result), `${marker} in the result`).not.toContain(marker);
  });

  it("the private words are still readable locally", () => {
    for (const marker of Object.values(MARKERS)) expect(state("review.md")).toContain(marker);
    expect(git("check-ignore", "projects/demo/.continuity/review.md").trim()).toBe("projects/demo/.continuity/review.md");
    expect(result.privateFile).toBe(project(".continuity", "review.md"));
  });

  it("facts stay in the shared report", () => {
    const md = state("report.md");
    expect(result.markdown).toBe(md);
    expect(md).toContain("| 1 | `hook` |");
    expect(md).toContain("cinematic");
    expect(md).toContain("A question → One press → Done");
    expect(md).toContain("documented exceptions");
    expect(md).toContain("\n- Gate: ✅ pass — 0 errors, 1 warnings\n");
    expect(md).toContain("craft 4 (mean 4.2)");
    expect(md).toContain("**read-time** hook — short hold");
    expect(md).toContain("- #0 vs #1 → **#1**\n");
    expect(md).toContain("Review notes are kept locally in .continuity/review.md and are not shared.");
  });

  function expectPrivateWriteRefused(env?: NodeJS.ProcessEnv, why = "") {
    writeFileSync(project(".continuity", "review.md"), "previous contents");
    expect(() => report(env)).toThrow(expect.objectContaining({
      status: 1,
      stdout: expect.stringMatching(new RegExp(`Cannot verify that review\\.md stays private.*${why}`)),
    }));
    expect(state("review.md")).toBe("previous contents");
  }

  it("refuses private words when an ignore override exposes review.md", () => {
    const ignore = join(root, ".gitignore");
    const original = readFileSync(ignore, "utf8");
    try {
      writeFileSync(ignore, original + "\n!projects/demo/.continuity/review.md\n");
      expectPrivateWriteRefused();
    } finally {
      writeFileSync(ignore, original);
    }
  });

  it("refuses to overwrite a tracked review even when the ignore rule matches", () => {
    const file = "projects/demo/.continuity/review.md";
    git("add", "-f", file);
    try {
      expectPrivateWriteRefused(undefined, "it is tracked.*git rm --cached projects/demo/\\.continuity/review\\.md");
    } finally {
      git("rm", "--cached", "-q", file);
    }
  });

  it("replaces the private file without writing through a link", async () => {
    const { link, stat } = await import("node:fs/promises");
    const file = project(".continuity", "review.md");
    const other = join(root, "other.md");
    rmSync(file);
    writeFileSync(other, "untouched");
    await link(other, file);
    report();
    expect(readFileSync(other, "utf8")).toBe("untouched");
    expect(state("review.md")).toContain(MARKERS.note);
    if (process.platform !== "win32") expect((await stat(file)).mode & 0o077).toBe(0);
  });

  function withIgnored(extra: string, fn: () => void) {
    const ignore = join(root, ".gitignore");
    const original = readFileSync(ignore, "utf8");
    try {
      writeFileSync(ignore, `${original}\n${extra}\n`);
      fn();
    } finally {
      writeFileSync(ignore, original);
    }
  }

  // What a hook run by `git commit -- <path>` inherits: an index that does not hold what is tracked.
  it("asks this project's index, not the caller's", () => {
    const file = "projects/demo/.continuity/review.md";
    git("add", "-f", file);
    try {
      expectPrivateWriteRefused({ GIT_INDEX_FILE: `${root}.index` });
    } finally {
      git("rm", "--cached", "-qf", file);
      rmSync(`${root}.index`, { force: true });
    }
  });

  // What any hook in a linked worktree inherits.
  it("asks this project's repository, not the caller's", () => {
    const other = mkdtempSync(join(tmpdir(), "ct-other-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: other });
      report({ GIT_DIR: join(other, ".git") });
      expect(state("review.md")).toContain(MARKERS.note);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("does not rely on a temporary Git exclusion to keep private words out of the index", () => {
    const ignore = join(root, ".gitignore");
    const global = join(root, "temporary-excludes");
    renameSync(ignore, global);
    try {
      expectPrivateWriteRefused({ GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.excludesFile", GIT_CONFIG_VALUE_0: global });
      expectPrivateWriteRefused({ GIT_CONFIG_PARAMETERS: `'core.excludesFile'='${global}'` });
    } finally {
      renameSync(global, ignore);
    }
  });

  it("does not count a personal excludes file from the global config", () => {
    const ignore = join(root, ".gitignore");
    const excludes = join(root, "personal-excludes");
    const config = join(root, "personal-gitconfig");
    renameSync(ignore, excludes);
    try {
      writeFileSync(config, `[core]\n\texcludesFile = ${excludes}\n`);
      expectPrivateWriteRefused({ GIT_CONFIG_GLOBAL: config });
    } finally {
      renameSync(excludes, ignore);
      rmSync(config, { force: true });
    }
  });

  /** A `git` that drops a stray file into the stage folder it is asked about, then answers `code`. */
  function withStray(code: number | undefined, fn: (env: NodeJS.ProcessEnv) => void) {
    const bin = mkdtempSync(join(tmpdir(), "ct-git-"));
    const real = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    const answer = code === undefined ? "" : `exit ${code};`;
    writeFileSync(join(bin, "git"), `#!/bin/sh\ncase "$PWD" in */.review-*) : > stray; ${answer} esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
    const stages = () => readdirSync(project(".continuity")).filter((f) => f.startsWith(".review-"));
    try {
      fn({ PATH: `${bin}${delimiter}${process.env.PATH}` });
      expect(stages()).toHaveLength(1);
    } finally {
      for (const name of stages()) rmSync(project(".continuity", name), { recursive: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }

  it.skipIf(process.platform === "win32")("a stray file in the stage folder does not fail a good report", () => {
    writeFileSync(project(".continuity", "review.md"), "previous contents");
    withStray(undefined, (env) => report(env));
    expect(state("review.md")).toContain(MARKERS.note);
  });

  it.skipIf(process.platform === "win32")("a stray file in the stage folder does not hide why the write was refused", () => {
    withStray(1, (env) => expectPrivateWriteRefused(env));
  });

  it("does not offer ct init for a file in another repository", async () => {
    const { verifyPrivateFile } = await import("../src/cli/lib/private-files.js");
    const other = mkdtempSync(join(tmpdir(), "ct-elsewhere-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: other });
      const check = () => verifyPrivateFile(join(other, "review.md"));
      expect(check).toThrow("add a rule for it to the .gitignore of the repository that holds it");
      expect(check).not.toThrow("ct init adds");
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32").each(["my notes", "it's $HOME (a);b"])("gives a git rm command a shell can run for %j", async (name) => {
    const { verifyPrivateFile } = await import("../src/cli/lib/private-files.js");
    const path = `${name}/review.md`;
    mkdirSync(join(root, name));
    writeFileSync(join(root, path), "words");
    git("add", "-f", "--", path);
    try {
      let message = "";
      try {
        verifyPrivateFile(join(root, path));
      } catch (e) {
        message = (e as Error).message;
      }
      const command = /run `(git rm --cached .+)`\.$/.exec(message)![1];
      execFileSync("sh", ["-c", command], { cwd: root });
      expect(git("ls-files", "--", path)).toBe("");
    } finally {
      git("rm", "--cached", "--ignore-unmatch", "-qf", "--", path);
      rmSync(join(root, name), { recursive: true });
    }
  });

  it("checks the temporary file as well as review.md", () => {
    withIgnored("!projects/demo/.continuity/.review-*", () => expectPrivateWriteRefused());
  });

  it("names the file to untrack or ignore", () => {
    withIgnored("!projects/demo/.continuity/review.md", () =>
      expectPrivateWriteRefused(undefined, "projects/demo/\\.continuity/review\\.md must be untracked and ignored"));
  });

  it("says why Git could not answer", () => {
    expectPrivateWriteRefused({ PATH: "" }, "spawnSync git ENOENT");
    const index = join(root, ".git", "index");
    const original = existsSync(index) ? readFileSync(index) : undefined;
    try {
      writeFileSync(index, "not an index");
      expectPrivateWriteRefused(undefined, "fatal: .*index");
    } finally {
      if (original) writeFileSync(index, original);
      else rmSync(index);
    }
  });

  it("changes no image when it refuses", () => {
    const { dir } = store.currentIteration("demo");
    mkdirSync(join(dir, "stills"), { recursive: true });
    writeFileSync(join(dir, "stills", "a.png"), "new poster");
    writeFileSync(join(dir, "sheet.png"), "new sheet");
    for (const name of ["poster.png", "sheet.png"]) writeFileSync(project(".continuity", name), "old");
    withIgnored("!projects/demo/.continuity/review.md", () => expectPrivateWriteRefused());
    expect(state("poster.png")).toBe("old");
    expect(state("sheet.png")).toBe("old");
    report();
    expect(state("poster.png")).toBe("new poster");
    expect(state("sheet.png")).toBe("new sheet");
  });

  it("removes only the old temporary folders a killed run left", () => {
    const at = (name: string) => project(".continuity", name);
    const old = new Date(Date.now() - 2 * 3_600_000);
    const outside = join(root, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "review.md"), "keep");
    for (const name of [".review-oldOne", ".review-in-use", ".review-newOne", ".review-backup", ".review-extra1", ".review-oldTwo"]) {
      mkdirSync(at(name));
      writeFileSync(join(at(name), "review.md"), "left behind");
      if (name !== ".review-backup" && name !== ".review-oldTwo") writeFileSync(join(at(name), ".continuity-review-stage"), "");
    }
    for (const name of [".review-backup", ".review-extra1"]) {
      writeFileSync(join(at(name), "keep.txt"), "keep");
    }
    writeFileSync(at(".review-aFile0"), "a file");
    symlinkSync(outside, at(".review-aLink0"), "dir");
    for (const name of [".review-oldOne", ".review-in-use", ".review-aFile0", ".review-backup", ".review-extra1", ".review-oldTwo"]) utimesSync(at(name), old, old);
    lutimesSync(at(".review-aLink0"), old, old);
    report();
    expect(existsSync(at(".review-oldOne"))).toBe(false);
    for (const name of [".review-backup", ".review-extra1", ".review-oldTwo"]) {
      expect(readFileSync(join(at(name), "review.md"), "utf8")).toBe("left behind");
      if (name !== ".review-oldTwo") expect(readFileSync(join(at(name), "keep.txt"), "utf8")).toBe("keep");
    }
    for (const name of [".review-newOne", ".review-in-use", ".review-aFile0", ".review-aLink0"]) expect(existsSync(at(name)), name).toBe(true);
    expect(readFileSync(join(outside, "review.md"), "utf8")).toBe("keep");
    for (const name of [".review-newOne", ".review-in-use", ".review-aFile0", ".review-aLink0"]) rmSync(at(name), { recursive: true });
    rmSync(outside, { recursive: true });
  });

  it("removes an old empty folder a run left before its marker", () => {
    const [old, fresh] = [".review-empty1", ".review-empty2"].map((name) => project(".continuity", name));
    mkdirSync(old);
    mkdirSync(fresh);
    const then = new Date(Date.now() - 2 * 3_600_000);
    utimesSync(old, then, then);
    report();
    expect(existsSync(old)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    rmSync(fresh, { recursive: true });
  });

  it("writes the private words in a workspace outside Git", () => {
    renameSync(join(root, ".git"), `${root}.git`);
    try {
      rmSync(project(".continuity", "review.md"));
      report();
      expect(state("review.md")).toContain(MARKERS.note);
    } finally {
      renameSync(`${root}.git`, join(root, ".git"));
    }
  });

  it("a new iteration does not show the last one's notes", () => {
    writeFileSync(project("scenes", "hook.tsx"), readFileSync(project("scenes", "hook.tsx"), "utf8") + "\n// second\n");
    rmSync(project("direction.json"));
    const s = store.readState("demo");
    s.verdicts = [];
    store.writeState("demo", s);
    expect(store.currentIteration("demo").n).toBe(2);
    report();
    expect(state("review.md")).toContain("No private notes on this iteration.");
    for (const marker of Object.values(MARKERS)) expect(state("review.md")).not.toContain(marker);
    expect(state("report.md")).not.toContain("review.md");
  });

  it("a damaged review record does not stop the report, or bring back an older critique", () => {
    const dir = store.iterationDir("demo", 2);
    writeFileSync(join(dir, "critique.md"), `${MARKERS.critique}\n`);
    mkdirSync(join(dir, "reviews"));
    for (const id of ["001", "002"]) writeFileSync(join(dir, "reviews", id + ".json"), '{ "id": "0');
    report();
    expect(state("review.md")).not.toContain(MARKERS.critique);
    expect(state("review.md")).toContain("## Critique\n\nThe latest review (002) is unreadable, so its critique is not shown.\n");
    expect(state("review.md")).not.toContain("No critique was saved");
    // The tests below are about an iteration without reviews.
    rmSync(join(dir, "reviews"), { recursive: true });
    rmSync(join(dir, "critique.md"));
  });

  it("a blank justification and a reasonless verdict are no private words", () => {
    release("");
    const s = store.readState("demo");
    s.verdicts = [{ a: 1, b: 2, winner: 2, reason: "", at: "2026-01-03T00:00:00Z" }, { a: 1, b: 2, winner: 2, reason: "  ", at: "2026-01-03T00:00:00Z" }];
    store.writeState("demo", s);
    report();
    expect(state("report.md")).toContain("- Released: 2026-01-02T00:00:00Z · no exceptions\n");
    expect(state("report.md")).toContain("- #1 vs #2 → **#2**\n");
    expect(state("report.md")).not.toContain("review.md");
    expect(state("review.md")).toContain("No private notes on this iteration.");
    expect(state("review.md")).not.toContain("—");
  });

  it("needs no ignore rule when there are no private words", () => {
    const ignore = join(root, ".gitignore");
    const original = readFileSync(ignore, "utf8");
    try {
      rmSync(ignore);
      report();
      expect(state("review.md")).toContain("No private notes on this iteration.");
    } finally {
      writeFileSync(ignore, original);
    }
  });
});

describe("sharedReport", () => {
  const full = (): import("../src/cli/lib/report.js").SharedFacts => ({
    title: "Title",
    logline: "Logline",
    direction: { profile: "cinematic", hook: "Hook", action: "Action", payoff: "Payoff", claims: [{ kind: "verified", text: "Claim", source: "Source" }] },
    proof: { origin: "Origin", sha256: "abc", blocked: [{ rule: "proof-rule", message: "why" }], inventory: [{ element: "hook.headline", kind: "claim", text: "Copy", source: "Doc" }] },
    format: { aspect: "16:9", width: 1920, height: 1080, fps: 30, duration: 3, theme: "litt-dark" },
    scenes: [{ id: "hook", start: 0, duration: 3, intent: "Intent", transition: "cut" }],
    iteration: 3,
    best: true,
    hash: "h4sh",
    earlierBest: 2,
    playback: { value: "muted", state: "current encode" },
    audio: { present: true, lufs: "-14", truePeakDb: "-1" },
    critic: { mode: "local measurements", issues: 1, shots: 2 },
    release: { at: "then", exceptions: true },
    coverage: "Checked 90 frames",
    deep: "requested",
    gate: { ok: true, errors: 0, warnings: 1 },
    scores: { axes: [{ axis: "intent", score: 4 }, { axis: "craft", score: 5 }], mean: 4.5 },
    render: { file: "out/demo.mp4", draft: true },
    findings: [{ rule: "read-time", element: "hook.headline", time: 1, message: "short hold" }],
    errors: 0,
    warnings: 1,
    sheet: true,
    history: [{ a: 1, b: 3, winner: 3 }],
    privateNotes: true,
  });

  it("prints every field it is given", () => {
    expect(shared.sharedReport(full()).split("\n")).toEqual([
      "# Title", "",
      "> Logline", "",
      "**Direction** · cinematic", "",
      "Hook → Action → Payoff", "",
      "- verified · Claim · Source", "",
      "## Product evidence", "",
      "Origin", "",
      "SHA-256 `abc`", "",
      "- **Blocked** proof-rule · why",
      "- hook.headline · claim · Copy · Doc", "",
      "**Format:** 16:9 · 1920×1080 · 30fps · 3s · theme `litt-dark`", "",
      "| # | Scene | In | Duration | Intent | Transition out |",
      "|---|---|---|---|---|---|",
      "| 1 | `hook` | 00:00.00 | 3s | Intent | cut |", "",
      "## Iteration #3 (best)", "",
      "- Sources: `h4sh`",
      "- Earlier best: #2 (excluded from this report)",
      "- Playback: muted (current encode)",
      "- Audio · -14 LUFS · -1 dBTP",
      "- Independent critic · local measurements · Technical issues 1 · Shots 2",
      "- Released: then · documented exceptions",
      "- Checked 90 frames",
      "- Deep check requested",
      "- Gate: ✅ pass — 0 errors, 1 warnings",
      "- Critique: intent 4 · craft 5 (mean 4.5)",
      "- Render: `out/demo.mp4` (draft)", "",
      "### Known issues (0 errors, 1 warnings)", "",
      "- **read-time** hook.headline @00:01.00 — short hold", "",
      "![contact sheet](sheet.png)", "",
      "## History", "",
      "- #1 vs #3 → **#3**", "",
      "Review notes are kept locally in .continuity/review.md and are not shared.", "",
    ]);
  });

  it("words the other states", () => {
    const md = shared.sharedReport({ ...full(), audio: { present: false }, release: { at: "then", exceptions: false }, deep: "no applicable fade assertions", gate: { ok: false, errors: 2, warnings: 0 } });
    expect(md).toContain("\n- Audio · silent\n");
    expect(md).toContain("\n- Released: then · no exceptions\n");
    expect(md).toContain("\n- Deep check · no applicable fade assertions\n");
    expect(md).toContain("\n- Gate: ❌ fail — 2 errors, 0 warnings\n");
    expect(shared.sharedReport({ ...full(), release: undefined })).toContain("\n- Release pending\n");
  });
});
