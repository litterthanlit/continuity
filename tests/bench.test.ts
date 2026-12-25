/**
 * The bench's judging: picks are stored before the key is revealed, and luck is stated. No `claude` call, no paid run.
 * The judging rules copy arbitrary bytes as videos, so they need no ffmpeg; only the real packing does (CT_SLOW=1).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as bench from "../bench/judge.js";
import type { Comparison, Outcome } from "../bench/judge.js";
import { PKG_ROOT } from "../src/paths.js";

const slow = process.env.CT_SLOW === "1";

const comparison = (pairs: number, kind: Comparison["kind"] = "change", missing: Comparison["pairs"][number]["missing"][] = []): Comparison => ({
  id: "cmp-1", at: "", kind, left: { run: "old-run" }, right: { run: "new-run" },
  pairs: Array.from({ length: pairs }, (_, i) => ({ id: `p${i + 1}`, brief: `b${i + 1}`, trial: 1, missing: missing[i] })),
});
/** One pick per pair, in order. */
const picks = (...groups: [number, Outcome][]) =>
  groups.flatMap(([n, outcome]) => Array<Outcome>(n).fill(outcome)).map((outcome, i) => ({ pair: `p${i + 1}`, outcome }));

describe("luck", () => {
  it("is the one-sided sign test", () => {
    expect(bench.luck(3, 1)).toBe(0.3125);
    expect(bench.luck(4, 0)).toBe(0.0625);
    expect(bench.luck(8, 2)).toBe(0.0546875);
    expect(bench.luck(10, 2)).toBe(0.019287109375);
    expect(bench.luck(0, 0)).toBe(1);
  });

  it("never rounds a chance that exists to 0.0%", () => {
    expect(bench.percent(0.3125)).toBe("31.3%");
    expect(bench.percent(0.0546875)).toBe("5.5%");
    expect(bench.percent(bench.luck(20, 0))).toBe("<0.1%");
    expect(bench.percent(0.0005)).toBe("0.1%");
    expect(bench.percent(1)).toBe("100.0%");
  });
});

describe("outcomeOf", () => {
  it.each<[Outcome | undefined, Outcome | undefined, Outcome | undefined]>([
    ["left", "left", "left"], ["right", "right", "right"], ["tie", "tie", "tie"], ["neither", "neither", "neither"],
    ["left", "right", "tie"], ["left", "tie", "tie"], ["right", "neither", "tie"],
    ["right", undefined, "right"], [undefined, "neither", "neither"], [undefined, undefined, undefined],
  ])("%s then %s is %s", (first, second, expected) => {
    expect(bench.outcomeOf(first, second)).toBe(expected);
  });
});

describe("tally", () => {
  it("does not take three wins of four as proof", () => {
    expect(bench.tally(comparison(4), picks([3, "right"], [1, "left"]))).toMatchObject({ judged: 4, right: 3, left: 1, luck: 0.3125, decision: "not proven" });
  });

  it("decides on eight of ten, either way", () => {
    expect(bench.tally(comparison(10), picks([8, "right"], [2, "left"]))).toMatchObject({ judged: 10, luck: 0.0546875, decision: "right is better" });
    expect(bench.tally(comparison(10), picks([8, "left"], [2, "right"]))).toMatchObject({ luck: 0.0546875, decision: "left is better" });
  });

  it.each<[number, number, number, string]>([
    [8, 2, 0, "right is better"],
    [9, 5, 0, "not proven"],
    [9, 8, 0, "not proven"],
    [12, 8, 0, "not proven"],
    [8, 0, 0, "not proven"],
    [8, 0, 2, "right is better"],
  ])("takes %i wins, %i losses and %i ties as %s", (wins, losses, ties, decision) => {
    const n = wins + losses + ties;
    expect(bench.tally(comparison(n), picks([wins, "right"], [losses, "left"], [ties, "tie"])).decision).toBe(decision);
    if (decision === "not proven") expect(bench.tally(comparison(n), picks([wins, "left"], [losses, "right"], [ties, "tie"])).decision).toBe(decision);
  });

  it("never decides a same-against-same run", () => {
    expect(bench.tally(comparison(10, "same"), picks([10, "right"])).decision).toBe("natural variation only");
  });

  it("counts neither as judged and as nobody's win, and two passes that differ as a tie", () => {
    const t = bench.tally(comparison(3), [...picks([1, "neither"], [1, "right"]), { pair: "p2", outcome: "left" as const }]);
    expect(t).toMatchObject({ judged: 2, neither: 1, ties: 1, left: 0, right: 0, unjudged: 1 });
  });

  it("keeps failed runs in the count, never as a win for the other side", () => {
    const c = comparison(10, "change", ["left", "both"]);
    const t = bench.tally(c, picks([10, "right"]));
    expect(t).toMatchObject({ briefs: 10, judged: 8, right: 8, unjudged: 0, missingLeft: 2, missingRight: 1, decision: "not proven" });
    expect(bench.view(c, t, true).lines.join("\n")).toMatch(/missing video, left: 2[\s\S]*missing video, right: 1/);
  });
});

describe("claudeArgs", () => {
  it("isolates the run from a person's settings and keeps the allow and deny lists", () => {
    const args = bench.claudeArgs("do it", ["Read", "Bash(npx ct:*)"], ["Edit(src/**)"], "m");
    const after = (f: string) => args[args.indexOf(f) + 1];
    expect(after("-p")).toBe("do it");
    expect(after("--setting-sources")).toBe("project");
    expect(args).toContain("--strict-mcp-config");
    expect(after("--allowedTools")).toBe("Read Bash(npx ct:*)");
    expect(after("--disallowedTools")).toBe("Edit(src/**)");
    expect(after("--model")).toBe("m");
    expect(bench.claudeArgs("do it", [], [])).not.toContain("--model");
  });
});

describe("compare, judge, tally", () => {
  const A = "20260101010101", B = "20260202020202";
  let tmp: string;
  let dirs: bench.Dirs;
  const walk = (d: string): string[] => readdirSync(d, { recursive: true, encoding: "utf8" }).map((f) => join(d, f));

  /** A run of one result per brief; a brief with no video is a failed run. */
  function writeRun(run: string, videos: [brief: string, video?: string][], extra: Record<string, unknown> = {}) {
    const results = videos.map(([brief, video], i) => {
      let render: string | undefined;
      if (video) {
        render = join(dirs.out, `bench-${brief}-${run}-${i}`, `bench-${brief}-${run}.mp4`);
        mkdirSync(join(render, ".."), { recursive: true });
        copyFileSync(join(tmp, `${video}.mp4`), render);
      }
      return { brief, project: `bench-${brief}-${run}`, processOk: !!video, render, ...extra };
    });
    writeFileSync(join(dirs.results, `${run}.json`), JSON.stringify(results));
  }

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), "ct-judging-"));
    for (const name of ["red", "blue"]) writeFileSync(join(tmp, `${name}.mp4`), `${name} video`);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  const fresh = (name: string) => {
    dirs = { root: PKG_ROOT, out: join(tmp, name, "out"), results: join(tmp, name, "results") };
    mkdirSync(dirs.results, { recursive: true });
  };
  const pack = (cmp: string, pair: string, pass: number, letter: string) => join(dirs.out, "judge", cmp, pair, `pass-${pass}`, `${letter}.mp4`);
  const publicPicks = (cmp: string) => join(dirs.results, `${cmp}.picks.jsonl`);
  const privatePicks = (cmp: string) => join(dirs.out, "judge-keys", cmp, "picks.jsonl");

  it("stores picks before the key is revealed", () => {
    fresh("main");
    writeRun(A, [["one", "red"], ["two", "red"], ["three", "red"]]);
    writeRun(B, [["one", "blue"], ["two", "blue"], ["three"]]);
    const { comparison: c } = bench.compare(dirs, A, B, copyFileSync);

    expect(c.kind).toBe("change");
    expect(c.pairs.map((p) => [p.id, p.brief, p.missing])).toEqual([["p1", "one", undefined], ["p2", "two", undefined], ["p3", "three", "right"]]);
    const shared = walk(join(dirs.out, "judge"));
    for (const f of shared) {
      expect(f.slice(dirs.out.length)).not.toContain(A);
      expect(f.slice(dirs.out.length)).not.toContain(B);
      expect(f).not.toContain("key");
    }
    expect(existsSync(join(dirs.out, "judge-keys", c.id, "p1.json"))).toBe(true);
    // The committed comparison has no A/B answer in it.
    expect(readFileSync(join(dirs.results, `${c.id}.json`), "utf8")).not.toMatch(/"(A|B|first)"/);
    // Pass 2 is pass 1 reversed.
    expect(readFileSync(pack(c.id, "p1", 2, "A"))).toEqual(readFileSync(pack(c.id, "p1", 1, "B")));

    bench.judge(dirs, c.id, "p1", 1, "A", "private words");
    expect(() => bench.judge(dirs, c.id, "p1", 1, "B")).toThrow(/final/);
    expect(() => bench.judge(dirs, c.id, "p9", 1, "A")).toThrow(/unknown pair/);
    expect(() => bench.judge(dirs, c.id, "p3", 1, "A")).toThrow(/no pack/);
    for (const f of walk(dirs.results)) expect(readFileSync(f, "utf8")).not.toContain("private words");
    expect(readFileSync(join(dirs.out, "judge-notes", `${c.id}.jsonl`), "utf8")).toContain("private words");
    // Nothing shared holds a note, and nothing public holds a pick.
    for (const f of walk(join(dirs.out, "judge")).filter((f) => !f.endsWith(".mp4") && statSync(f).isFile())) expect.fail(`${f} is in the shared folder`);
    expect(existsSync(publicPicks(c.id))).toBe(false);
    expect(readFileSync(privatePicks(c.id), "utf8")).toContain('"pair":"p1"');

    const progressOnly = (done: string) => {
      const t = bench.tallyComparison(dirs, c.id);
      expect(t.lines.join("\n")).toContain(done);
      for (const secret of [A, B, "left", "right", "not proven", "decision", "luck", "%", "tie"]) expect(JSON.stringify(t)).not.toContain(secret);
    };
    progressOnly("1 of 3 pairs judged");
    expect(() => bench.tallyComparison(dirs, c.id, true)).toThrow(/1 pair still without a pick/);
    expect(existsSync(publicPicks(c.id))).toBe(false);

    const bytes = readFileSync(pack(c.id, "p2", 1, "A"));
    copyFileSync(pack(c.id, "p2", 1, "B"), pack(c.id, "p2", 1, "A"));
    expect(() => bench.judge(dirs, c.id, "p2", 1, "A")).toThrow(/changed/);
    writeFileSync(pack(c.id, "p2", 1, "A"), bytes);
    bench.judge(dirs, c.id, "p2", 2, "tie");
    // Every pair has a pick, and still nothing shows until the reveal is asked for.
    progressOnly("2 of 3 pairs judged");
    expect(existsSync(publicPicks(c.id))).toBe(false);

    const shown = bench.tallyComparison(dirs, c.id, true);
    const text = shown.lines.join("\n");
    for (const part of [A, B, "2 of 3 pairs judged", "missing video, right: 1", "luck:", "decision: not proven"]) expect(text).toContain(part);
    const published = readFileSync(publicPicks(c.id), "utf8");
    expect(published).toBe(readFileSync(privatePicks(c.id), "utf8"));
    const [first] = published.split("\n");
    expect(JSON.parse(first)).toMatchObject({ comparison: c.id, pair: "p1", pass: 1, choice: "A" });
    expect(["left", "right"]).toContain(JSON.parse(first).outcome);

    // Closed: no late pick, and a second reveal rewrites nothing.
    expect(() => bench.judge(dirs, c.id, "p1", 2, "B")).toThrow(/this comparison is closed/);
    writeFileSync(privatePicks(c.id), "");
    expect(bench.tallyComparison(dirs, c.id, true).lines).toEqual(shown.lines);
    expect(readFileSync(publicPicks(c.id), "utf8")).toBe(published);
    // A fresh clone has the results and no out/.
    rmSync(dirs.out, { recursive: true });
    for (const reveal of [false, true]) expect(bench.tallyComparison(dirs, c.id, reveal).lines).toEqual(shown.lines);
    expect(() => bench.judge(dirs, c.id, "p2", 1, "A")).toThrow(/closed/);
  });

  it("refuses to copy a render that no longer matches its recorded digest", () => {
    fresh("swapped");
    writeRun(A, [["one", "red"]], { artifactDigest: "0".repeat(64) });
    writeRun(B, [["one", "blue"]]);
    expect(bench.compare(dirs, A, B, copyFileSync).comparison.pairs[0].missing).toBe("left");
  });

  it("pairs by brief and trial, and calls a same revision and model the same", () => {
    fresh("trials");
    const same = { revision: "abc", model: "m" };
    // No `trial` in A (an older file): the order of repeats gives it. B was stopped before its second trial of `one`.
    writeRun(A, [["one", "red"], ["two", "red"], ["one", "red"]], same);
    writeRun(B, [["two", "blue"], ["one", "blue"]], same);
    const { comparison: c } = bench.compare(dirs, A, B, copyFileSync);
    expect(c.kind).toBe("same");
    expect(c.pairs.map((p) => [p.brief, p.trial, p.missing])).toEqual([["one", 1, undefined], ["two", 1, undefined], ["one", 2, "right"]]);
  });

  it("pairs a run with itself and reports the odd one out", () => {
    fresh("self");
    writeRun(A, [["one", "red"], ["one", "blue"], ["one", "red"], ["two", "red"], ["two", "blue"]]);
    const { comparison: c, odd } = bench.compare(dirs, A, undefined, copyFileSync);
    expect(c.kind).toBe("same");
    expect(c.pairs.map((p) => [p.brief, p.trial])).toEqual([["one", 1], ["two", 1]]);
    expect(odd).toEqual(["one trial 3"]);
  });

  it("loads the committed results, none of which is the same as another", () => {
    const committed = { root: PKG_ROOT, out: join(tmp, "none"), results: join(PKG_ROOT, "bench/results") };
    const runs = readdirSync(committed.results).filter((f) => /^\d+\.json$/.test(f)).map((f) => f.slice(0, -5));
    expect(runs.length).toBeGreaterThanOrEqual(6);
    for (const run of runs) expect(bench.loadRun(committed, run).length).toBeGreaterThan(0);
    expect(bench.kindOf(bench.refOf("x", bench.loadRun(committed, runs[0])), bench.refOf("y", bench.loadRun(committed, runs[1])))).toBe("change");
  });

  const cli = (args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, ["--import", "tsx", join(PKG_ROOT, "bench/run.ts"), ...args], {
      cwd: PKG_ROOT, encoding: "utf8", env: { ...process.env, BENCH_RESULTS: dirs.results, BENCH_OUT: dirs.out, ...env },
    });

  it("says when a same-against-same could not be recognised", () => {
    const line = /same-against-same could not be recognised/;
    fresh("unknown-model");
    // No videos: nothing to pack, so the command runs without ffmpeg.
    const said = (a: Record<string, unknown>, b: Record<string, unknown>) => {
      writeRun(A, [["one"]], a);
      writeRun(B, [["one"]], b);
      const r = cli(["compare", A, B]);
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain(A);
      expect(r.stdout).not.toContain(B);
      return r.stdout;
    };
    expect(said({ revision: "abc" }, { revision: "abc" })).toMatch(line);
    expect(said({ revision: "abc", model: "m" }, { revision: "abc" })).toMatch(line);
    expect(said({ revision: "abc", model: "m" }, { revision: "abc", model: "m" })).not.toMatch(line);
    expect(said({ revision: "abc" }, { revision: "def" })).not.toMatch(line);
    expect(said({}, {})).not.toMatch(line);
  });

  it("works from the command line: judge says only recorded, summary takes only runs", () => {
    fresh("cli");
    writeRun(A, [["one", "red"]]);
    writeRun(B, [["one", "blue"]]);
    const id = bench.compare(dirs, A, B, copyFileSync).comparison.id;
    const resultFile = join(tmp, "cli", "result.json");
    const judged = cli(["judge", id, "p1", "--pass", "1", "--pick", "B", "--note", "private words"], { CT_RESULT_FILE: resultFile });
    expect(judged.status).toBe(0);
    expect(judged.stdout.split("\n")[0]).toBe("recorded");
    expect(judged.stdout).toContain("judge-notes");
    expect(judged.stdout).not.toMatch(/left|right/);
    for (const run of [A, B]) expect(judged.stdout).not.toContain(run);
    expect(JSON.parse(readFileSync(resultFile, "utf8"))).toMatchObject({ recorded: true });
    expect(cli(["judge", id, "p1", "--pass", "1", "--pick", "A"]).status).toBe(1);
    expect(cli(["judge", id, "p1", "--pass", "3", "--pick", "A"]).status).toBe(2);
    const progress = cli(["tally", id]).stdout;
    expect(progress).toContain("1 of 1 pairs judged");
    expect(progress).not.toContain("decision");
    expect(cli(["tally", id, "--reveal"]).stdout).toContain("decision: not proven");
    const late = cli(["judge", id, "p1", "--pass", "2", "--pick", "A"]);
    expect([late.status, late.stderr.trim()]).toEqual([1, "this comparison is closed"]);
    expect(cli(["summary", id]).status).toBe(2);
    expect(cli(["compare", A, "--self", B]).status).toBe(2);
  });

  it("fails by name without ffmpeg, leaving no half-made comparison", () => {
    fresh("no-ffmpeg");
    writeRun(A, [["one", "red"]]);
    writeRun(B, [["one", "blue"]]);
    const r = cli(["compare", A, B], { HYPERFRAMES_FFMPEG_PATH: join(tmp, "no-such-ffmpeg") });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/cannot run ffmpeg .*no-such-ffmpeg/);
    expect(readdirSync(dirs.results).sort()).toEqual([`${A}.json`, `${B}.json`]);
    for (const folder of ["judge", "judge-keys"]) {
      const made = join(dirs.out, folder);
      expect(existsSync(made) ? readdirSync(made) : []).toEqual([]);
    }
  });

  it.skipIf(!slow)("packs with ffmpeg from the command line: metadata gone, streams unchanged", () => {
    fresh("real");
    for (const [name, colour, run] of [["real-red", "red", A], ["real-blue", "blue", B]]) {
      const r = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=${colour}:s=64x64:d=0.2:r=10`,
        "-metadata", `title=bench-${run}`, "-metadata:s:v:0", `handler_name=bench-${run}`, "-pix_fmt", "yuv420p", join(tmp, `${name}.mp4`)]);
      expect(r.status).toBe(0);
    }
    const streams = (f: string) => spawnSync("ffmpeg", ["-v", "error", "-i", f, "-map", "0", "-c", "copy", "-f", "streamhash", "-"], { encoding: "utf8" }).stdout;
    writeRun(A, [["one", "real-red"]]);
    writeRun(B, [["one", "real-blue"]]);
    // The originals do name their run in the container; the packed copies must not.
    expect(readFileSync(join(tmp, "real-red.mp4")).includes(`bench-${A}`)).toBe(true);
    const resultFile = join(tmp, "real", "result.json");
    const made = cli(["compare", A, B], { CT_RESULT_FILE: resultFile });
    expect(made.status).toBe(0);
    expect(made.stdout).not.toContain(A);
    expect(made.stdout).not.toContain(B);
    const id = (JSON.parse(readFileSync(resultFile, "utf8")) as { comparison: string }).comparison;
    const packed = ["A", "B"].map((letter) => pack(id, "p1", 1, letter));
    for (const f of packed) {
      const probe = spawnSync("ffprobe", ["-v", "error", "-show_format", "-show_streams", f], { encoding: "utf8" });
      expect(probe.status).toBe(0);
      expect(probe.stdout).not.toContain("bench-");
      expect(readFileSync(f).includes("bench-")).toBe(false);
    }
    expect(packed.map(streams).sort()).toEqual([streams(join(tmp, "real-red.mp4")), streams(join(tmp, "real-blue.mp4"))].sort());
    expect(streams(packed[0])).toContain("SHA256=");
    expect(cli(["judge", id, "p1", "--pass", "1", "--pick", "A"]).status).toBe(0);
    expect(cli(["tally", id, "--reveal"]).stdout).toContain("decision: not proven");
  });
});
