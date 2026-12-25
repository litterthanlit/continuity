import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { rel } from "../../paths.js";
import { requireSlug } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { feedbackOf, picksOf, readDecisions, winnerOf } from "../lib/decisions.js";
import { color, log, warn } from "../lib/log.js";
import { iterationDir, iterationForHash, readState } from "../lib/store.js";
import { emitResult } from "../lib/result.js";
import { critiqueGaps, readCritique, readReviews, reviewsDir, standing } from "../lib/reviews.js";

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
    const iterations = s.iterations.map((it) => {
      const { records, damaged, latest } = readReviews(slug, it.n);
      const reviews = records.map((r) => {
        const file = r.critique && join(reviewsDir(slug, it.n), r.critique);
        const { text, problem } = file ? readCritique(file) : {};
        return { ...r, standing: standing(slug, r, it, r === latest), file, critiqueGaps: critiqueGaps(text), critiqueProblem: problem };
      });
      return { ...it, dir: iterationDir(slug, it.n), reviews, damagedReviews: damaged };
    });
    emitResult({
      slug,
      best: s.best ?? null,
      currentHash: combined,
      current: iterationForHash(s, combined)?.n ?? null,
      changedSinceLast: !s.iterations.some((i) => i.hash === combined),
      iterations,
      verdicts,
      feedback,
      damagedDecisions: damaged,
    });
    for (const line of damaged) warn(`decisions.jsonl: line ${line} is unreadable and was left out`);
    if (!s.iterations.length) {
      log("no iterations yet — run `npx ct check " + slug + "`");
      return 0;
    }
    for (const it of iterations) {
      const cur = it.hash === combined ? color.cyan(" ← current sources") : "";
      const best = s.best === it.n ? color.green(" ★ best") : "";
      const gate = it.gate ? (it.gate.ok ? color.green(`gate ✔ (${it.gate.warnings}w)`) : color.red(`gate ✖ ${it.gate.errors}e ${it.gate.warnings}w`)) : color.dim("gate —");
      const scores = it.scores ? " scores " + Object.entries(it.scores).map(([k, v]) => `${k[0]}${v}`).join(" ") : "";
      const playback = it.review ? " · playback " + it.review.playback : "";
      const release = it.release ? " · signed off " + it.release.at : "";
      log(`#${it.n} ${it.hash} ${gate}${it.render ? " · " + (it.render.draft ? "draft" : "final") + " render" : ""}${scores}${playback}${release}${best}${cur}`);
      const dir = iterationDir(slug, it.n);
      if (existsSync(dir)) {
        const files = readdirSync(dir).filter((f) => f !== "src" && !f.startsWith("."));
        if (files.length) log(color.dim(`    ${rel(dir)}/{${files.join(",")}}`));
      }
      if (it.note) log(color.dim(`    ${it.note}`));
      for (const r of it.reviews) {
        const video = r.cut && (r.cut.draft ? "draft" : "final");
        log(color.dim(`    ${["review " + r.id, "mean " + r.scores.mean, video, r.standing, r.standing !== "superseded" && r.critiqueGaps[0] === "no critique" && "critique missing"].filter(Boolean).join(" · ")}`));
        if (r.critiqueProblem) log(color.yellow(`    review ${r.id}: its critique ${r.critiqueProblem === "missing" ? "file is missing" : "cannot be read"}`));
      }
      for (const id of it.damagedReviews) log(color.yellow(`    review ${id} is unreadable and was left out`));
    }
    // Of each iteration's newest review only: an older critique is not brought back.
    const latest = iterations
      .flatMap((it) => it.reviews.filter((r) => r.standing !== "superseded" && r.critiqueGaps[0] !== "no critique"))
      .sort((x, y) => x.at.localeCompare(y.at))
      .at(-1);
    if (latest) log(`latest critique: ${rel(latest.file as string)} (iteration #${latest.iteration})`);
    for (const f of feedback.slice(-5)) {
      // By code point, so that a cut never splits an emoji.
      const line = Array.from(f.words.split(/[\r\n\u2028\u2029]+/).find((l) => l.trim()) ?? "");
      log(color.dim(`feedback ${f.id}${f.cut ? " · #" + f.cut.iteration : ""}: ${line.slice(0, 100).join("")}${line.length > 100 ? "…" : ""}`));
    }
    for (const v of verdicts.slice(-5)) log(color.dim(`verdict: #${v.a} vs #${v.b} → ${v.winner ? "#" + v.winner : v.outcome} · ${v.by}${v.reason ? " — " + v.reason : ""}`));
    if (!s.iterations.some((i) => i.hash === combined)) log(color.yellow("sources changed since the last iteration — run `npx ct check " + slug + "`"));
    return 0;
  },
};
