/**
 * Continuity bench runner.
 *
 *   pnpm bench list                         # briefs
 *   pnpm bench run [brief…] [--model m]     # run /make-video headlessly per brief
 *   pnpm bench summary <runId>              # table of a run's results
 *   pnpm bench compare <runA> <runB>        # pairwise packs per brief
 *
 * Each brief becomes project `bench-<brief>-<runId>`; results go to
 * bench/results/<runId>.json. Runs are slow and spend model tokens — run them
 * deliberately (e.g. after a harness change), not in CI.
 */
import { randomInt } from "node:crypto";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { PKG_ROOT as ROOT, PROJECTS_DIR, OUT_DIR } from "../src/paths.js";
import { sourceHash } from "../src/build/hash.js";
import { digest, editorialHash } from "../src/cli/lib/review.js";
import { iterationDir, readState } from "../src/cli/lib/store.js";

const BRIEFS = join(ROOT, "bench/briefs");
const RESULTS = join(ROOT, "bench/results");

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
}

/** The Bash commands this repo allows its agents (.claude/settings.json). */
const PROJECT_ALLOW = (JSON.parse(readFileSync(join(ROOT, ".claude/settings.json"), "utf8")) as { permissions: { allow: string[] } }).permissions.allow;

const briefs = () => readdirSync(BRIEFS).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, "")).sort();

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}

function runBrief(brief: string, runId: string, model?: string): BriefResult {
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
  const args = ["-p", prompt, "--output-format", "json", "--permission-mode", "acceptEdits", "--allowedTools", allow.join(" "), "--disallowedTools", engine.join(" ")];
  if (model) args.push("--model", model);
  const t0 = Date.now();
  const r = spawnSync("claude", args, { cwd: ROOT, encoding: "utf8", timeout: 3 * 60 * 60_000, maxBuffer: 64 * 1024 * 1024 });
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
    ["intent", "composition", "typography", "temporal", "craft"].every(k => (current.scores?.[k] ?? 0) >= 4));
  const metrics = current && join(iterationDir(project, current.n), "motion.json");
  const ok = !!(processOk && technicalPass && creativePass && current?.release && current.release.digest === current.render?.digest && metrics && existsSync(metrics));
  return {
    brief,
    project,
    ok, processOk, technicalPass, creativePass, hash: current?.hash, model,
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
  const file = join(RESULTS, `${runId}.json`);
  const results = JSON.parse(readFileSync(file, "utf8")) as BriefResult[];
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
        `${r.wallSeconds}s`.padEnd(7) +
        (r.costUsd !== undefined ? `$${r.costUsd.toFixed(2)}` : ""),
    );
  }
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "list") {
    for (const b of briefs()) console.log(`${b.padEnd(22)} ${readFileSync(join(BRIEFS, `${b}.md`), "utf8").split("\n")[0].replace(/^#\s*/, "")}`);
    return;
  }
  if (cmd === "run") {
    const which = rest.filter((a, i) => !a.startsWith("--") && !(i > 0 && rest[i - 1].startsWith("--")));
    const list = which.length ? which : briefs();
    const repeats = Number(flag(rest, "repeat") ?? 1);
    if (!Number.isInteger(repeats) || repeats < 1 || repeats > 100 || list.some(b => !briefs().includes(b))) throw new Error("Choose known briefs and --repeat 1..100");
    const runId = new Date().toISOString().replace(/\D/g, "");
    if (spawnSync("claude", ["--version"]).status !== 0) {
      console.error("the `claude` CLI is required for bench runs (Claude Code headless mode).");
      process.exit(1);
    }
    mkdirSync(RESULTS, { recursive: true });
    const results: BriefResult[] = [];
    for (let trial = 1; trial <= repeats; trial++) for (const b of list) {
      console.log(`▶ ${b} …`);
      results.push(runBrief(b, runId + "-" + trial, flag(rest, "model")));
      writeFileSync(join(RESULTS, `${runId}.json`), JSON.stringify(results, null, 2) + "\n");
    }
    summary(runId);
    return;
  }
  if (cmd === "summary") return summary(rest[0]);
  if (cmd === "compare") {
    const [a, b] = rest;
    const ra = JSON.parse(readFileSync(join(RESULTS, `${a}.json`), "utf8")) as BriefResult[];
    const rb = JSON.parse(readFileSync(join(RESULTS, `${b}.json`), "utf8")) as BriefResult[];
    const artifact = (r: BriefResult) => {
      if (!r.render || !r.render.endsWith(".mp4")) return;
      const path = resolve(ROOT, r.render);
      if (!path.startsWith(OUT_DIR + sep) || !existsSync(path)) return;
      if (r.artifactDigest && r.artifactDigest !== digest(path)) return;
      return path;
    };
    for (const x of ra) {
      const index = rb.findIndex(r => r.brief === x.brief);
      if (index < 0) continue;
      const [y] = rb.splice(index, 1);
      const left = artifact(x);
      const right = artifact(y);
      if (!left || !right) {
        console.log(x.brief + " · missing or changed MP4, comparison unavailable");
        continue;
      }
      const pack = mkdtempSync(join(OUT_DIR, "judge-"));
      const order = randomInt(2) ? [left, right] : [right, left];
      for (const pass of [0, 1]) {
        const dir = join(pack, "pass-" + (pass + 1));
        mkdirSync(dir);
        copyFileSync(order[pass], join(dir, "A.mp4"));
        copyFileSync(order[1 - pass], join(dir, "B.mp4"));
      }
      writeFileSync(join(pack, "key.json"), JSON.stringify({ firstPass: order, brief: x.brief }));
      console.log(x.brief + " · share each pass separately, keep key.json private · " + pack);
    }
    return;
  }
  console.error(`unknown command ${cmd}`);
  process.exit(2);
}

main();
