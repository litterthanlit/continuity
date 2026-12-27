import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launchPlan, type Storyboard } from "../../spec/storyboard.js";
import { critiqueGaps, readCritique, readReviews, reviewsDir, standing } from "./reviews.js";
import type { IterationRecord } from "./store.js";

// These are observations a reviewer can test without access to any reference assets.
export const benchmarks = [
  "Hypher — follow one saved decision across tools. What survives each cut and proves the promise?",
  "Tempo — one turn starts a visible countdown. What can we delete while keeping cause and effect?",
  "Kora — a pad strike writes a waveform. What is distinctive with the logo hidden and what does sound add?",
];

export function launchReview(sb: Storyboard) {
  const plan = launchPlan(sb);
  const action = plan?.beats.find((b) => b.launch === "action");
  const setup = action && plan && Math.round((100 * action.at) / plan.duration);
  return {
    benchmarks,
    plan,
    prompts: [
      "Watch muted before reading the plan. Recall the product, action and changed state. Cite the actual first readable times.",
      ...(setup !== undefined
        ? [`The director budgets ${setup}% of the film before the action. Which setup shot earns that time? Try opening on the action.`]
        : ["Mark one beat each with launch set to hook, action, result and payoff."]),
      "Name the signature move and the weakest shot. Does its removal change the meaning?",
      "Where does the viewer feel the benefit? Listen for a cue that helps or competes. Recommend revise or present before scoring.",
    ],
  };
}

// A historical score belongs to the saved storyboard, even after the working copy changes.
export function launchSnapshot(dir: string): boolean {
  const file = join(dir, "src", "storyboard.json");
  if (!existsSync(file)) return false;
  const sb = JSON.parse(readFileSync(file, "utf8")) as Storyboard;
  return Array.isArray(sb?.scenes) && sb.scenes.some((s) => Array.isArray(s?.beats) && s.beats.some((b) => b?.launch));
}

/** Recheck the latest saved decision when a verdict promotes a historical cut or a release signs off. */
export function launchReady(slug: string, it: IterationRecord): boolean {
  const { latest } = readReviews(slug, it.n, it.hash);
  return (
    !!latest?.launch && !!latest.critique && !!latest.playback &&
    latest.playback === it.review?.playback &&
    standing(slug, latest, it, true, it.hash) === "current" &&
    launchCritique(readCritique(join(reviewsDir(slug, it.n), latest.critique)).text).ready
  );
}

export function launchCritique(text?: string) {
  const gaps = critiqueGaps(text);
  const lines = text?.split(/\r?\n/).map((line) => line.trim()) ?? [];
  const decisions = lines.filter((line) => /^Launch:/i.test(line));
  const decision = decisions.length === 1 && /^Launch:\s*(present|revise)$/i.exec(decisions[0]);
  if (!decision) gaps.push("expected one Launch: present or Launch: revise line");
  for (const field of ["Recall", "Identity", "Cut", "Payoff"]) {
    if (!lines.some((line) => new RegExp("^" + field + ":\\s*\\S", "i").test(line))) gaps.push("missing " + field);
  }
  const recommendation = decision ? decision[1].toLowerCase() : undefined;
  return { gaps, recommendation, ready: recommendation === "present" && gaps.length === 0 };
}
