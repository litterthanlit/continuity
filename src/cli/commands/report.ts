import { verifyPrivateFile } from "../lib/private-files.js";
import { copyFileSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildProject } from "../../build/build.js";
import { digest, editorialHash, validReview } from "../lib/review.js";
import { stateDir, rel, WORK_ROOT, projectDir } from "../../paths.js";
import { directionSchema } from "../../themes/direction.js";
import { countBySeverity } from "../../spec/findings.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { feedbackOf, picksOf, readDecisions, winnerOf } from "../lib/decisions.js";
import { log, ok, warn } from "../lib/log.js";
import { iterationDir, readFindings, readState } from "../lib/store.js";
import { fmtTime } from "../lib/times.js";
import { emitResult } from "../lib/result.js";
import { productProof } from "../lib/proof.js";
import { pickLabel, privateReview, sharedReport, type PrivateWords, type SharedFacts } from "../lib/report.js";
import { findLatestCritique, readReviews } from "../lib/reviews.js";
import { AXES } from "./iterate.js";

const MARKER = ".continuity-review-stage";

// An old directory with a matching name alone could be somebody's backup. Reclaim only an empty
// one, or a marked stage with its expected files, never a directory tree or a link.
function removeStale(dir: string) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !/^\.review-[A-Za-z0-9]{6}$/.test(e.name)) continue;
    const path = join(dir, e.name);
    try {
      const info = lstatSync(path);
      if (!info.isDirectory() || Date.now() - info.mtimeMs <= 3_600_000) continue;
      const files = readdirSync(path, { withFileTypes: true });
      // Empty: the run was killed before it wrote the marker.
      if (files.length && (!files.some((f) => f.name === MARKER) || files.some((f) => !f.isFile() || (f.name !== MARKER && f.name !== "review.md")))) continue;
      rmSync(join(path, "review.md"), { force: true });
      rmSync(join(path, MARKER), { force: true });
      rmdirSync(path);
    } catch {
      /* A changed or inaccessible stage stays, and the report goes on. */
    }
  }
}

function writePrivateReview(file: string, text: string, secret: boolean) {
  const dir = realpathSync(dirname(file));
  const stage = mkdtempSync(join(dir, ".review-"));
  const temp = join(stage, "review.md");
  try {
    if (secret) verifyPrivateFile(file, temp);
    writeFileSync(join(stage, MARKER), "", { flag: "wx" });
    // Replace the directory entry, never follow an existing link or reuse its permissions.
    writeFileSync(temp, text, { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
  } finally {
    try {
      rmSync(temp, { force: true });
      rmSync(join(stage, MARKER), { force: true });
      rmdirSync(stage);
    } catch {
      /* A stray file keeps the stage. That neither fails the report nor replaces its error. */
    }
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

    const { damaged, latest } = readReviews(slug, it.n);
    // Who chose is left off a verdict from before the log: nobody recorded it.
    const { decisions, damaged: damagedDecisions } = readDecisions(slug);
    // Said here, not in report.md.
    for (const line of damagedDecisions) warn(`decisions.jsonl: line ${line} is unreadable and was left out`);
    const picks = picksOf(decisions).map((d) => ({
      a: d.options[0].iteration,
      b: d.options[1].iteration,
      winner: winnerOf(d) ?? (d.outcome as "tie" | "neither" | "later"),
      by: d.by === "unknown" ? undefined : d.by,
      words: d.words,
    }));
    const critique = findLatestCritique(slug, it.n);
    const words: PrivateWords = {
      slug,
      iteration: it.n,
      note: it.note,
      critique: critique.text,
      lost: critique.problem && { problem: critique.problem, review: critique.review },
      scored: Boolean(it.scores),
      unreadable: latest ? undefined : damaged.at(-1),
      justification: it.release?.justification,
      directionReason: d?.reason,
      // A verdict without a reason has no words to keep; the shared history already lists it.
      verdicts: picks.filter((v) => v.words?.trim()).map((v) => ({ label: pickLabel(v), reason: v.words! })),
      // All of it, not only this iteration's: what was said about an earlier cut still holds.
      feedback: feedbackOf(decisions).map((f) => ({
        label: [f.id, f.at, f.cut && `iteration #${f.cut.iteration}`, f.scene, f.time !== undefined && fmtTime(f.time)].filter(Boolean).join(" · "),
        words: f.words,
      })),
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
      history: picks.map((v) => ({ a: v.a, b: v.b, winner: v.winner, by: v.by })),
      privateNotes: Boolean(words.note || words.critique || words.justification || words.directionReason || words.verdicts.length),
    };

    const privateFile = join(stateDir(slug), "review.md");
    // Even the presence of feedback is private, so it must never change the shared report's flag.
    const containsPrivateWords = facts.privateNotes || Boolean(words.feedback?.length);
    writePrivateReview(privateFile, privateReview(words), containsPrivateWords);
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
