/**
 * `ct report` against a throwaway git repo. report.md is committed, so no private word may reach it.
 * The work root is fixed when src/paths.ts is first imported, so CT_ROOT is set before the store is
 * imported: do not add a static import of anything under src/ that reaches paths.ts.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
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
let review: typeof import("../src/cli/lib/review.js");
const previousRoot = process.env.CT_ROOT;
let result: { markdown: string; file: string; privateFile: string };

const project = (...p: string[]) => join(root, "projects", "demo", ...p);
const state = (name: string) => readFileSync(project(".continuity", name), "utf8");
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });

function report() {
  const out = join(root, ".git", "ct-result.json");
  execFileSync(process.execPath, [join(pkg, "bin", "ct.mjs"), "report", "demo"], {
    cwd: root,
    env: { ...process.env, CT_ROOT: root, CT_RESULT_FILE: out },
    stdio: "pipe",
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

  // An iteration with a reviewed, released render, so the release line is printed.
  const { n, dir, record } = store.currentIteration("demo");
  const video = join(dir, "render.mp4");
  writeFileSync(video, "not really a video");
  const digest = review.digest(video);
  const editorial = review.editorialHash("demo");
  writeFileSync(join(dir, "review.json"), JSON.stringify({ hash: record.hash, editorial, video: "render.mp4", digest, audio: { present: false } }));
  writeFileSync(join(dir, "critique.md"), `# Critique\n\n${MARKERS.critique}\n`);
  store.writeFindings(dir, "findings.json", [{ source: "lint", rule: "read-time", severity: "warning", scene: "hook", message: "short hold" }]);
  store.updateIteration("demo", n, {
    gate: { ok: true, errors: 0, warnings: 1, at: "2026-01-01T00:00:00Z" },
    render: { file: relative(root, video), draft: false, at: "2026-01-01T00:00:00Z", digest },
    release: { digest, editorial, at: "2026-01-02T00:00:00Z", justification: `client said\n## ${MARKERS.justification}` },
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
});

afterAll(() => {
  if (previousRoot === undefined) delete process.env.CT_ROOT;
  else process.env.CT_ROOT = previousRoot;
  rmSync(root, { recursive: true, force: true });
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
    for (const marker of markers) expect(result.markdown, `${marker} in the result`).not.toContain(marker);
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
    expect(md).toContain("1 warnings");
    expect(md).toContain("craft 4 (mean 4.2)");
    expect(md).toContain("**read-time** hook — short hold");
    expect(md).toContain("- #0 vs #1 → **#1**\n");
    expect(md).toContain("Review notes are kept locally in .continuity/review.md and are not shared.");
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
    writeFileSync(join(dir, "reviews", "001.json"), '{ "id": "0');
    report();
    expect(state("review.md")).not.toContain(MARKERS.critique);
  });
});
