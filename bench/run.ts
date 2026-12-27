/**
 * Continuity bench runner.
 *
 *   pnpm bench list                         # briefs
 *   pnpm bench study                        # three authored pairs, no model calls
 *   pnpm bench screen <cmp> --pass 1        # offline blind screening of a single pass
 *   pnpm bench intake <cmp> --file <path> [--pair p1]  # preview or confirm a single answer
 *   pnpm bench run [brief…] [--model m]     # run /make-video headlessly per brief
 *   pnpm bench summary <runId>              # table of a run's results
 *   pnpm bench compare <runA> <runB>        # blind packs, one pair per brief and trial
 *   pnpm bench compare <runA> --self        # same against same: trials 1+2, 3+4 of one run
 *   pnpm bench judge <cmp> <pair> --pass 1|2 --pick A|B|tie|neither [--note "…"]
 *   pnpm bench tally <cmp>                  # progress only
 *   pnpm bench tally <cmp> --reveal         # once every pair has a pick: counts, luck, decision; closes it
 *
 * Each brief becomes project `bench-<brief>-<runId>`; results go to
 * bench/results/<runId>.json (BENCH_RESULTS and BENCH_OUT move results and packs). Runs are slow and spend model tokens — run them
 * deliberately (e.g. after a harness change), not in CI.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PKG_ROOT as ROOT, PROJECTS_DIR, OUT_DIR } from "../src/paths.js";
import { sourceHash } from "../src/build/hash.js";
import { UsageError, flagBool, flagNum, flagStr, parseArgs, validateArgs } from "../src/cli/lib/args.js";
import type { Command } from "../src/cli/lib/command.js";
import { emitResult } from "../src/cli/lib/result.js";
import { digest, editorialHash } from "../src/cli/lib/review.js";
import { iterationDir, readState } from "../src/cli/lib/store.js";
import { launchReady, launchSnapshot } from "../src/cli/lib/launch.js";
import { writeScreening } from "./screen.js";
import { intake } from "./intake.js";
import { study } from "./study.js";
import { claudeArgs, compare, judge, loadRun, tallyComparison, unrecognisedSame, type Dirs } from "./judge.js";

const BRIEFS = join(ROOT, "bench/briefs");
const RESULTS = resolve(process.env.BENCH_RESULTS || join(ROOT, "bench/results"));
const DIRS: Dirs = { root: ROOT, out: resolve(process.env.BENCH_OUT || OUT_DIR), results: RESULTS };

interface BriefResult {
  brief: string;
  project: string;
  ok: boolean;
  processOk: boolean;
  technicalPass: boolean;
  creativePass: boolean;
  hash?: string;
  revision?: string;
  artifactDigest?: string;
  model?: string;
  motion?: unknown;
  playback?: string;
  wallSeconds: number;
  costUsd?: number;
  turns?: number;
  gate?: { ok: boolean; errors: number; warnings: number };
  scores?: Record<string, number>;
  iterations: number;
  render?: string;
  error?: string;
  trial?: number;
  claudeVersion?: string;
  /** Run without the person's own settings, plugins or memory. */
  isolated?: boolean;
}

/** The Bash commands this repo allows its agents (.claude/settings.json). */
const PROJECT_ALLOW = (JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8")) as { permissions: { allow: string[] } }).permissions.allow;

const briefs = () => readdirSync(BRIEFS).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")).sort();

function runBrief(brief: string, runId: string, trial: number, claudeVersion: string, model?: string): BriefResult {
  const project = `bench-${brief}-${runId}`;
  // A brief's input files (bench/assets/<brief>/) are staged in the project, so every run gets the
  // same input without copying anything (runs may not run cp, nor write outside projects/).
  const assets = join(ROOT, "bench/assets", brief);
  if (existsSync(assets)) cpSync(assets, join(PROJECTS_DIR, project, "assets"), { recursive: true });
  const prompt =
    `/make-video ${join("bench/briefs", `${brief}.md`)} --slug ${project}\n\n` +
    `This is an unattended benchmark run: never ask the user questions — make reasonable assumptions and record them in brief.md. ` +
    `Finish with final render, video review, score, local release check and report. Record playback honestly. Without playback leave release pending.`;
  // The project's own allow list (.claude/settings.json) is ignored until someone accepts the workspace
  // trust dialog, which a fresh checkout or container never has: grant the same commands here.
  const allow = [...PROJECT_ALLOW, "Read", "Write", "Edit", "Glob", "Grep", "Task", "Agent"];
  // The run is measured, so it must not change what measures it: no edits outside projects/.
  const engine = ["src", "bin", "plugin", "templates", "tests", "bench", "scripts", ".claude"].flatMap((d) => [`Edit(${d}/**)`, `Write(${d}/**)`]);
  const args = claudeArgs(prompt, allow, engine, model);
  const t0 = Date.now();
  const env = { ...process.env, CT_MEMORY: "off", CT_LIBRARY: "off", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
  const r = spawnSync("claude", args, { cwd: ROOT, env, encoding: "utf8", timeout: 3 * 60 * 60_000, maxBuffer: 64 * 1024 * 1024 });
  const wallSeconds = Math.round((Date.now() - t0) / 1000);
  let meta: { total_cost_usd?: number; num_turns?: number; is_error?: boolean; result?: string } = {};
  try {
    meta = JSON.parse(r.stdout);
  } catch {
    /* not JSON */
  }
  const state = existsSync(join(PROJECTS_DIR, project)) ? readState(project) : { iterations: [], verdicts: [] as unknown[] };
  const last = state.iterations[state.iterations.length - 1];
  const processOk = r.status === 0 && !meta.is_error && !!r.stdout && !!meta.result;
  const current = last && last.hash === sourceHash(project).combined ? last : undefined;
  const file = current?.render && join(ROOT, current.render.file);
  const technicalPass = !!(current?.gate?.ok && current.gate.deep && !current.render?.draft && file && existsSync(file) && current.render?.digest === digest(file));
  const creativePass = !!(current?.review && current.review.editorial === editorialHash(project) && current.review.digest === current.render?.digest &&
    (!launchSnapshot(iterationDir(project, current.n)) || launchReady(project, current)) &&
    ["intent", "composition", "typography", "temporal", "craft"].every(k => (current.scores?.[k] ?? 0) >= 4));
  const metrics = current && join(iterationDir(project, current.n), "motion.json");
  const ok = !!(processOk && technicalPass && creativePass && current?.release && current.release.digest === current.render?.digest && metrics && existsSync(metrics));
  return {
    brief,
    project,
    ok, processOk, technicalPass, creativePass, hash: current?.hash, model,
    trial, claudeVersion, isolated: true,
    revision: spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).stdout?.trim(),
    artifactDigest: current?.render?.digest,
    playback: current?.review?.playback,
    motion: metrics && existsSync(metrics) ? JSON.parse(readFileSync(metrics, "utf8")) : undefined,
    wallSeconds,
    costUsd: meta.total_cost_usd,
    turns: meta.num_turns,
    gate: current?.gate ? { ok: current.gate.ok, errors: current.gate.errors, warnings: current.gate.warnings } : undefined,
    scores: current?.scores,
    iterations: state.iterations.length,
    render: current?.render?.file,
    error: ok ? undefined : (processOk ? "Incomplete release evidence" : r.stderr || meta.result || "Agent run failed").slice(-2000),
  };
}

function summary(runId: string) {
  const results = loadRun(DIRS, runId) as BriefResult[];
  emitResult({ run: runId, file: join(RESULTS, `${runId}.json`), results });
  console.log(`run ${runId}`);
  const approved = results.filter(r => r.ok && r.creativePass && r.technicalPass).length;
  const total = results.reduce((sum, r) => sum + (r.costUsd ?? 0), 0);
  console.log(`${approved}/${results.length} approved · cost per approval ${approved && results.every(r => r.costUsd !== undefined) ? "$" + (total / approved).toFixed(2) : "—"}`);
  console.log("brief".padEnd(22) + "run tech art ship  gate      mean  I C Ty Te Cr  iters  time   cost");
  for (const r of results) {
    const s = r.scores ?? {};
    const gate = r.gate ? (r.gate.ok ? `✔ ${r.gate.warnings}w` : `✖ ${r.gate.errors}e`) : "—";
    console.log(
      r.brief.padEnd(22) +
        [r.processOk, r.technicalPass, r.creativePass, r.processOk === undefined ? undefined : r.ok]
          .map(v => v === undefined ? "—" : v ? "✓" : "×").join("    ").padEnd(19) +
        gate.padEnd(10) +
        String(s.mean ?? "—").padEnd(6) +
        ["intent", "composition", "typography", "temporal", "craft"].map((k) => String(s[k] ?? "-")).join(" ").padEnd(13) +
        String(r.iterations).padEnd(7) +
        (r.wallSeconds === undefined ? "—" : `${r.wallSeconds}s`).padEnd(7) +
        (r.costUsd !== undefined ? `$${r.costUsd.toFixed(2)}` : ""),
    );
  }
}

const COMMANDS: Record<string, Pick<Command, "flags" | "positionals">> = {
  list: { flags: {}, positionals: 0 },
  study: { flags: {}, positionals: 0 },
  run: { flags: { model: "string", repeat: "number" }, positionals: Infinity },
  summary: { flags: {}, positionals: 1 },
  compare: { flags: { self: "boolean" }, positionals: 2 },
  screen: { flags: { pass: "number" }, positionals: 1 },
  intake: { flags: { file: "string", pair: "string" }, positionals: 1 },
  judge: { flags: { pass: "number", pick: "string", note: "string" }, positionals: 2 },
  tally: { flags: { reveal: "boolean" }, positionals: 1 },
};

async function main() {
  const [cmd = "list", ...rest] = process.argv.slice(2);
  if (!Object.hasOwn(COMMANDS, cmd)) throw new UsageError(`unknown command ${cmd}`);
  const args = parseArgs(rest, COMMANDS[cmd].flags);
  validateArgs(args, COMMANDS[cmd]);
  if (args.flags.help || args.flags.h) {
    console.log(`commands: ${Object.keys(COMMANDS).join(", ")} (see bench/run.ts)`);
    return;
  }
  if (cmd === "list") {
    for (const b of briefs()) console.log(`${b.padEnd(22)} ${readFileSync(join(BRIEFS, `${b}.md`), "utf8").split("\n")[0].replace(/^#\s*/, "")}`);
    emitResult({ briefs: briefs() });
    return;
  }
  if (cmd === "study") {
    const result = study(DIRS);
    console.log(`${result.run} · ${result.comparison} · three authored pairs\n${result.file}`);
    emitResult(result);
    return;
  }
  if (cmd === "run") {
    const list = args._.length ? args._ : briefs();
    const repeats = flagNum(args, "repeat") ?? 1;
    if (!Number.isInteger(repeats) || repeats < 1 || repeats > 100 || list.some(b => !briefs().includes(b))) throw new UsageError("Choose known briefs and --repeat 1..100");
    const runId = new Date().toISOString().replace(/\D/g, "");
    const version = spawnSync("claude", ["--version"], { encoding: "utf8" });
    if (version.status !== 0) throw new Error("the `claude` CLI is required for bench runs (Claude Code headless mode).");
    mkdirSync(RESULTS, { recursive: true });
    const results: BriefResult[] = [];
    for (let trial = 1; trial <= repeats; trial++) for (const b of list) {
      console.log(`▶ ${b} …`);
      results.push(runBrief(b, runId + "-" + trial, trial, version.stdout.trim(), flagStr(args, "model")));
      writeFileSync(join(RESULTS, `${runId}.json`), JSON.stringify(results, null, 2) + "\n");
    }
    summary(runId);
    return;
  }
  if (cmd === "summary") return summary(args._[0]);
  if (cmd === "compare") {
    const [a, b] = args._;
    const self = flagBool(args, "self");
    if (!a || self === !!b) throw new UsageError("compare <runA> <runB>, or compare <run> --self");
    const { comparison, packs, odd } = compare(DIRS, a, b);
    console.log(`${comparison.id} · ${comparison.pairs.length} pairs`);
    for (const p of comparison.pairs) {
      console.log(`${p.id} · ${p.brief} · ${p.missing ? "no video: counted, not judged" : join(packs, p.id)}`);
    }
    for (const o of odd) console.log(`odd one out, not paired: ${o}`);
    if (unrecognisedSame(comparison)) console.log("same-against-same could not be recognised: the revisions match but a model is unknown, so this is a change comparison");
    console.log("Show a judge one pass of a pair and the brief. Never share out/judge-keys.");
    emitResult({ comparison: comparison.id, packs, pairs: comparison.pairs.map(p => ({ id: p.id, brief: p.brief, missing: !!p.missing })), odd });
    return;
  }
  if (cmd === "screen") {
    const file = writeScreening(DIRS, args._[0], flagNum(args, "pass") ?? NaN);
    console.log(file);
    emitResult({ file });
    return;
  }
  if (cmd === "intake") {
    const file = flagStr(args, "file");
    if (!args._[0] || !file) throw new UsageError("intake <cmp> --file <path> [--pair p1]");
    return intake(DIRS, args._[0], file, flagStr(args, "pair"));
  }
  if (cmd === "judge") {
    const [id, pair] = args._;
    const { notes } = judge(DIRS, id, pair, flagNum(args, "pass") ?? NaN, flagStr(args, "pick") ?? "", flagStr(args, "note"));
    console.log("recorded");
    if (notes) console.log(`note kept private, not in bench/results: ${notes}`);
    emitResult({ recorded: true, notes });
    return;
  }
  const { lines, data } = tallyComparison(DIRS, args._[0], flagBool(args, "reveal"));
  for (const line of lines) console.log(line);
  emitResult(data);
}

try {
  await main();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = e instanceof UsageError ? 2 : 1;
}
