import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { WORK_ROOT } from "../../paths.js";
import { buildProject } from "../../build/build.js";
import { productProof } from "../lib/proof.js";
import { flagStr, requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { probe } from "../lib/ffmpeg.js";
import { fail, ok } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { digest, validReview, type Review } from "../lib/review.js";
import { iterationDir, readFindings, readState, updateIteration, type IterationRecord } from "../lib/store.js";
import { AXES } from "./iterate.js";
import { launchReady } from "../lib/launch.js";
import { launchPlan } from "../../spec/storyboard.js";

export function releaseIssues(it: IterationRecord, review: Review | undefined, justification?: string) {
  const issues: string[] = [];
  if (!it.gate?.ok || !it.gate.deep) issues.push("Pass ct check --deep");
  if (it.gate?.warnings && !justification) issues.push("Resolve gate warnings or document --justify");
  if (!AXES.every(k => (it.scores?.[k] ?? 0) >= 4)) issues.push("Score at least 4 on each axis");
  if (!it.render?.digest || it.render.draft || !it.render.file.endsWith(".mp4")) issues.push("Render a final MP4 with QC");
  if (!review || review.hash !== it.hash || review.video !== "render.mp4" || review.digest !== it.render?.digest ||
      review.digest !== it.review?.digest || review.editorial !== it.review?.editorial) {
    issues.push("Run ct review and score the final encode against the current brief");
  } else if (it.review?.playback !== "full" && !(it.review?.playback === "muted" && !review.audio.present)) {
    issues.push("Review playback at 1× and muted mobile size, including audio when present");
  }
  return issues;
}

export const release: Command = {
  name: "release",
  summary: "Check final MP4, review, claims, scores and deep gate before local sign-off.",
  usage: "ct release <project> [--justify \"warning rationale\"]",
  flags: { justify: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const it = readState(slug).iterations.at(-1);
    if (!it || it.hash !== sourceHash(slug).combined) throw new Error("No current evidence. Run ct check --deep");
    const dir = iterationDir(slug, it.n);
    const review = validReview(slug, dir, it.hash);
    const justification = flagStr(a, "justify")?.trim();
    const issues = releaseIssues(it, review, justification);
    const file = it.render && resolve(WORK_ROOT, it.render.file);
    if (!file || !existsSync(file) || digest(file) !== it.render?.digest) issues.push("Delivery file missing or changed");
    else if (!it.render?.draft && file.endsWith(".mp4")) {
      const info = await probe(file);
      const coverage = readFindings(dir, "findings.json").find(f => f.rule === "frame-coverage")?.data;
      if (coverage?.first !== 0 || coverage.fps !== info.fps || typeof coverage.count !== "number" ||
          !info.frames || coverage.count < info.frames) {
        issues.push("Missing full frame coverage for this encode. Run ct check --deep");
      }
    }
    if (!existsSync(join(dir, "motion.json"))) issues.push("Missing motion analysis");
    const build = await buildProject(slug, { write: false });
    if (!build.ok || build.hash !== it.hash) issues.push("Cannot verify current product copy");
    else for (const f of productProof(build).issues) issues.push(f.rule + " · " + f.message);
    if (build.storyboard && launchPlan(build.storyboard) && !launchReady(slug, it)) {
      issues.push("Complete the launch critique on the final encode and resolve any revise recommendation");
    }
    if (sourceHash(slug).combined !== it.hash) issues.push("Sources changed during release");
    for (const name of ["findings.json", "render-findings.json", "qc-final-mp4.json"]) {
      if (!existsSync(join(dir, name))) issues.push("Missing " + name);
      for (const f of readFindings(dir, name)) {
        if (f.severity === "error" || (f.severity === "warning" && !justification)) issues.push(f.rule + " · " + f.message);
      }
    }
    emitResult({ ok: !issues.length, issues, iteration: it.n, file });
    if (issues.length || !review) {
      fail([...new Set(issues)].join("\n"));
      return 1;
    }
    updateIteration(slug, it.n, { release: { digest: review.digest, editorial: review.editorial, at: new Date().toISOString(), justification } });
    ok("Local release approved · " + file);
    return 0;
  },
};
