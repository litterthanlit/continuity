import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildProject } from "../../build/build.js";
import { digest, editorialHash, validReview } from "../lib/review.js";
import { stateDir, rel, WORK_ROOT, projectDir } from "../../paths.js";
import { directionSchema } from "../../themes/direction.js";
import { countBySeverity } from "../../spec/findings.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { log, ok } from "../lib/log.js";
import { iterationDir, readFindings, readState } from "../lib/store.js";
import { emitResult } from "../lib/result.js";
import { productProof } from "../lib/proof.js";
import { privateReview, sharedReport, type PrivateWords, type SharedFacts } from "../lib/report.js";
import { AXES } from "./iterate.js";

// Looks for .git on disk only: a workspace versioned just through GIT_DIR/GIT_WORK_TREE counts as
// outside Git and is not checked.
function inGitWorkspace(dir: string): boolean {
  for (let root = dir; ; root = dirname(root)) {
    const marker = join(root, ".git");
    // Linked worktrees have a gitfile. An empty .git directory alone is not a repository.
    if (statSync(marker, { throwIfNoEntry: false })?.isFile() || existsSync(join(marker, "HEAD"))) return true;
    if (dirname(root) === root) return false;
  }
}

// A commit hook hands down variables that point Git at another repository or index (`git rev-parse --local-env-vars`).
function ownGitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX"]) delete env[name];
  return env;
}

// A worktree may override the template ignores, or already track review.md.
// Check the actual index (no --no-index) before writing any private text.
function verifyIgnored(dir: string, paths: string[], file: string) {
  for (const path of paths) {
    const check = spawnSync("git", ["check-ignore", "--quiet", "--", path], { cwd: dir, env: ownGitEnv(), encoding: "utf8" });
    if (check.status === 0) continue;
    const why = check.status === 1
      ? `${rel(file)} must be untracked and ignored by Git (ct init adds the rule)`
      : `git check-ignore failed: ${(check.error?.message ?? (check.stderr || `signal ${check.signal}`)).trim().replace(/\s+/g, " ")}`;
    throw new Error(`Cannot verify that review.md stays private: ${why}.`);
  }
}

// What a killed run left behind. A run holds its folder for seconds, so only hour-old ones go: never one in use.
function removeStale(dir: string) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    // isDirectory is false for a link, so none is followed.
    if (!e.isDirectory() || !/^\.review-[A-Za-z0-9]{6}$/.test(e.name)) continue;
    const path = join(dir, e.name);
    const age = Date.now() - (lstatSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    if (age <= 3_600_000) continue;
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {
      /* e.g. another user's folder: it stays, and the report goes on */
    }
  }
}

function writePrivateReview(file: string, text: string, secret: boolean) {
  const dir = realpathSync(dirname(file));
  const stage = mkdtempSync(join(dir, ".review-"));
  const temp = join(stage, "review.md");
  try {
    if (secret && inGitWorkspace(dir)) verifyIgnored(dir, [join(dir, "review.md"), temp], file);
    // Replace the directory entry, never follow an existing link or reuse its permissions.
    writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  removeStale(dir);
}

export const reportCmd: Command = {
  name: "report",
  summary: "Write .continuity/report.md (+ poster.png, sheet.png) summarising the project, current iteration, scores and known issues. Notes, critique and reasons go to the Git-ignored .continuity/review.md.",
  usage: "ct report <project>",
  flags: {},
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const b = await buildProject(slug, { write: false });
    const s = readState(slug);
    const last = s.iterations[s.iterations.length - 1];
    if (!b.ok || !last || last.hash !== b.hash) throw new Error("No current build evidence. Run ct check before reporting.");
    const it = last;
    const artifact = it.render && resolve(WORK_ROOT, it.render.file);
    if (artifact && (!existsSync(artifact) || (it.render?.digest && digest(artifact) !== it.render.digest))) {
      throw new Error("The recorded render is missing or changed. Re-render before reporting.");
    }
    const sb = b.storyboard;
    const treatment = join(projectDir(slug), "direction.json");
    const d = existsSync(treatment) ? directionSchema.parse(JSON.parse(readFileSync(treatment, "utf8"))) : undefined;
    const proof = productProof(b);
    const dir = iterationDir(slug, it.n);

    // Each shared field is picked by name, so a new field on a record stays private until it is added here.
    let audio: SharedFacts["audio"];
    let critic: SharedFacts["critic"];
    const evidence = validReview(slug, dir, it.hash);
    if (evidence && evidence.digest === it.render?.digest) {
      audio = evidence.audio.present ? { present: true, lufs: evidence.audio.lufs, truePeakDb: evidence.audio.truePeakDb } : { present: false };
      const criticFile = join(dir, "critic.json");
      if (existsSync(criticFile)) {
        const c = JSON.parse(readFileSync(criticFile, "utf8"));
        if (c.hash === it.hash && c.digest === evidence.digest && c.editorial === evidence.editorial) {
          const mode = c.creative ? "local measurements and model review" : "local measurements";
          critic = { mode, issues: c.issues.length, shots: c.shots.length };
        }
      }
    }
    const released = !proof.issues.length && it.release && evidence && it.release.digest === evidence.digest && it.release.editorial === editorialHash(slug);
    const checks = readFindings(dir, "findings.json");
    const findings = [...checks, ...readFindings(dir, "render-findings.json")].filter((f) => f.severity !== "info");
    const c = countBySeverity(findings);
    const sheets = existsSync(dir) ? readdirSync(dir).filter((f) => /^sheet(-1)?\.png$/.test(f)) : [];

    const words: PrivateWords = {
      slug,
      iteration: it.n,
      note: it.note,
      critique: readFileSafe(join(dir, "critique.md")),
      justification: it.release?.justification,
      directionReason: d?.reason,
      // A verdict without a reason has no words to keep; the shared history already lists it.
      verdicts: s.verdicts.filter((v) => v.reason?.trim()).map((v) => ({ label: `#${v.a} vs #${v.b} → #${v.winner}`, reason: v.reason })),
    };
    const facts: SharedFacts = {
      title: sb?.title ?? slug,
      logline: sb?.logline,
      direction: d && {
        profile: d.profile,
        hook: d.hook,
        action: d.action,
        payoff: d.payoff,
        claims: d.claims.map((cl) => ({ kind: cl.kind, text: cl.text, source: cl.source })),
      },
      proof: proof.sha256 || proof.issues.length
        ? {
            origin: proof.origin,
            sha256: proof.sha256,
            blocked: proof.issues.map((f) => ({ rule: f.rule, message: f.message })),
            inventory: proof.inventory.map((i) => ({ element: i.element, kind: i.kind, text: i.text, source: i.source })),
          }
        : undefined,
      format: b.timeline && sb
        ? { aspect: sb.format.aspect, width: b.timeline.width, height: b.timeline.height, fps: b.timeline.fps, duration: b.timeline.duration, theme: sb.theme }
        : undefined,
      scenes: b.timeline && sb
        ? sb.scenes.map((sc, i) => ({ id: sc.id, start: b.timeline!.scenes[i].start, duration: sc.duration, intent: sc.intent, transition: sc.transition?.type ?? "cut" }))
        : [],
      iteration: it.n,
      best: s.best === it.n,
      hash: it.hash,
      earlierBest: s.best && s.best !== it.n ? s.best : undefined,
      playback: it.review && {
        value: it.review.playback,
        state: it.review.editorial !== editorialHash(slug) ? "brief changed" : it.review.digest !== it.render?.digest ? "earlier encode" : "current encode",
      },
      audio,
      critic,
      release: released ? { at: it.release!.at, exceptions: Boolean(it.release!.justification) } : undefined,
      coverage: checks.find((f) => f.rule === "frame-coverage")?.message,
      deep: it.gate?.deep ? (checks.some((f) => f.rule === "motion-assertions") ? "no applicable fade assertions" : "requested") : undefined,
      gate: it.gate && { ok: it.gate.ok, errors: it.gate.errors, warnings: it.gate.warnings },
      scores: it.scores && { axes: AXES.map((k) => ({ axis: k, score: it.scores![k] })), mean: it.scores.mean },
      render: it.render && { file: it.render.file, draft: it.render.draft },
      findings: findings.slice(0, 20).map((f) => ({ rule: f.rule, element: f.element, scene: f.scene, time: f.time, message: f.message })),
      errors: c.errors,
      warnings: c.warnings,
      sheet: sheets.length > 0,
      history: s.verdicts.map((v) => ({ a: v.a, b: v.b, winner: v.winner })),
      privateNotes: Boolean(words.note || words.critique || words.justification || words.directionReason || words.verdicts.length),
    };

    const privateFile = join(stateDir(slug), "review.md");
    writePrivateReview(privateFile, privateReview(words), facts.privateNotes);
    // Images go after the private write, so a refusal leaves the old report and its images together.
    const stills = join(dir, "stills");
    if (existsSync(stills)) {
      const files = readdirSync(stills).filter((f) => f.endsWith(".png")).sort();
      if (files.length) copyFileSync(join(stills, files[0]), join(stateDir(slug), "poster.png"));
    }
    if (sheets.length) copyFileSync(join(dir, sheets[0]), join(stateDir(slug), "sheet.png"));
    const out = join(stateDir(slug), "report.md");
    const markdown = sharedReport(facts);
    writeFileSync(out, markdown);
    emitResult({ file: out, privateFile, iteration: it.n, markdown });
    ok(`wrote ${rel(out)} (private notes: ${rel(privateFile)})`);
    log(markdown.split("\n").slice(0, 6).join("\n"));
    return 0;
  },
};

function readFileSafe(p: string): string {
  try {
    return readFileSync(p, "utf8");
  } catch {
    return "";
  }
}
