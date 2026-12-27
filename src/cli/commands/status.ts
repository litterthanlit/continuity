import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { rel } from "../../paths.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { feedbackOf, picksOf, readDecisions, winnerOf } from "../lib/decisions.js";
import { color, excerpt, log, printable, warn } from "../lib/log.js";
import { iterationDir, iterationForHash, readState } from "../lib/store.js";
import { emitResult } from "../lib/result.js";
import { launchCritique } from "../lib/launch.js";
import { critiqueGaps, type CritiqueProblem, readCritique, readReviews, reviewsDir, standing } from "../lib/reviews.js";

interface Reviewed {
  n: number;
  reviews: { id: string; at: string; file: string | null; critiqueGaps: string[]; critiqueProblem?: CritiqueProblem }[];
  damagedReviews: string[];
}

/**
 * Speaks only for the project's newest review: no older critique ever stands in for it. A damaged
 * record has no time to sort by, so one that ends the newest reviewed iteration counts as newest.
 */
function latestCritiqueLine(iterations: Reviewed[], broken: Map<number, string>): string | undefined {
  const newest = iterations
    .flatMap((it) => it.reviews.map((r) => ({ n: it.n, r })))
    .sort((x, y) => String(x.r.at).localeCompare(String(y.r.at)))
    .at(-1);
  const damaged = [iterations.findLast((it) => it.reviews.length || it.damagedReviews.length)?.n, newest?.n].find((n) => broken.has(n!));
  if (damaged !== undefined) return `none — review ${broken.get(damaged)} of iteration #${damaged} is unreadable`;
  if (!newest) return undefined;
  const { n, r } = newest;
  const none = `none — review ${r.id} of iteration #${n}`;
  if (r.critiqueProblem) return `${none}: its critique ${PROBLEM[r.critiqueProblem]}`;
  return r.critiqueGaps[0] === "no critique" ? `${none} saved none` : `${rel(r.file!)} (iteration #${n})`;
}

const PROBLEM = { missing: "file is missing", unreadable: "cannot be read" };

export const status: Command = {
  name: "status",
  summary: "Iteration history: gate results, renders, scores, verdicts, feedback and the current best.",
  usage: "ct status <project>",
  flags: {},
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const s = readState(slug);
    const { combined } = sourceHash(slug);
    const { decisions, damaged } = readDecisions(slug);
    const feedback = feedbackOf(decisions);
    const verdicts = picksOf(decisions).map((d) => ({ a: d.options[0].iteration, b: d.options[1].iteration, winner: winnerOf(d), outcome: d.outcome, by: d.by, reason: d.words, at: d.at }));
    /** By iteration, the id of its last review when that record is damaged. */
    const broken = new Map<number, string>();
    const iterations = s.iterations.map((it) => {
      const { records, damaged, latest } = readReviews(slug, it.n, it.hash);
      const reviews = records.map((r) => {
        const file = r.critique && join(reviewsDir(slug, it.n), r.critique);
        const { text, problem } = file ? readCritique(file) : {};
        const launch = r.launch ? launchCritique(text) : undefined;
        return { ...r, standing: standing(slug, r, it, r === latest, combined), file, critiqueGaps: launch?.gaps ?? critiqueGaps(text), recommendation: launch?.recommendation, critiqueProblem: problem };
      });
      if (!latest && damaged.length) broken.set(it.n, damaged.at(-1)!);
      return { ...it, dir: iterationDir(slug, it.n), reviews, damagedReviews: damaged };
    });
    // A restore can put a different cut on screen than the one most recently critiqued.
    const current = iterationForHash(s, combined)?.n ?? null;
    const review = iterations.find((it) => it.n === current)?.reviews.find((r) => r.standing === "current");
    const currentCritique = review?.file && !review.critiqueProblem && review.critiqueGaps[0] !== "no critique" ? review.file : null;
    emitResult({
      slug,
      best: s.best ?? null,
      currentHash: combined,
      current,
      currentCritique,
      changedSinceLast: !s.iterations.some((i) => i.hash === combined),
      iterations,
      verdicts,
      feedback,
      damagedDecisions: damaged,
    });
    for (const line of damaged) warn(`decisions.jsonl: line ${line} is unreadable and was left out`);
    const sayFeedback = () => {
      for (const f of feedback.slice(-5)) log(color.dim(`feedback ${printable(f.id)}${f.cut ? " · #" + f.cut.iteration : ""}: ${excerpt(f.words)}`));
    };
    if (!s.iterations.length) {
      log("no iterations yet — run `npx ct check " + slug + "`");
      sayFeedback();
      return 0;
    }
    for (const it of iterations) {
      const cur = it.hash === combined ? color.cyan(" ← current sources") : "";
      const best = s.best === it.n ? color.green(" ★ best") : "";
      const gate = it.gate ? (it.gate.ok ? color.green(`gate ✔ (${it.gate.warnings}w)`) : color.red(`gate ✖ ${it.gate.errors}e ${it.gate.warnings}w`)) : color.dim("gate —");
      const scores = it.scores ? " scores " + Object.entries(it.scores).map(([k, v]) => `${k[0]}${v}`).join(" ") : "";
      const playback = it.review ? " · playback " + printable(it.review.playback) : "";
      const release = it.release ? " · signed off " + printable(it.release.at) : "";
      log(`#${it.n} ${it.hash} ${gate}${it.render ? " · " + (it.render.draft ? "draft" : "final") + " render" : ""}${scores}${playback}${release}${best}${cur}`);
      const dir = iterationDir(slug, it.n);
      if (existsSync(dir)) {
        const files = readdirSync(dir).filter((f) => f !== "src" && !f.startsWith("."));
        if (files.length) log(color.dim(`    ${rel(dir)}/{${printable(files.join(","))}}`));
      }
      if (it.note) log(color.dim(`    ${excerpt(it.note)}`));
      for (const r of it.reviews) {
        const video = r.cut && (r.cut.draft ? "draft" : "final");
        const parts = ["review " + r.id, "mean " + r.scores.mean, video, r.standing, r.recommendation, r.standing !== "superseded" && r.critiqueGaps[0] === "no critique" && "critique missing"];
        log(color.dim(`    ${printable(parts.filter(Boolean).join(" · "))}`));
        if (r.critiqueProblem) log(color.yellow(`    review ${printable(r.id)}: its critique ${PROBLEM[r.critiqueProblem]}`));
      }
      for (const id of it.damagedReviews) log(color.yellow(`    review ${id} is unreadable and was left out`));
    }
    const latest = latestCritiqueLine(iterations, broken);
    if (latest) log(`latest critique: ${printable(latest)}`);
    log(`current critique: ${currentCritique ? printable(rel(currentCritique)) : "none"}`);
    sayFeedback();
    for (const v of verdicts.slice(-5)) log(color.dim(`verdict: #${v.a} vs #${v.b} → ${v.winner ? "#" + v.winner : v.outcome} · ${v.by}${v.reason ? " — " + excerpt(v.reason) : ""}`));
    if (!s.iterations.some((i) => i.hash === combined)) log(color.yellow("sources changed since the last iteration — run `npx ct check " + slug + "`"));
    return 0;
  },
};
