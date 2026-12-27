import { cpSync, existsSync, lstatSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { decodeAudio } from "../../audio/analyze.js";
import { buildProject } from "../../build/build.js";
import { sourceHash } from "../../build/hash.js";
import { projectDir, rel } from "../../paths.js";
import { StoryboardSchema } from "../../spec/storyboard.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { assess, improves, inspectShots, type Edit } from "../lib/critic.js";
import { energyCurve } from "../lib/energy.js";
import { log } from "../lib/log.js";
import { launchReview } from "../lib/launch.js";
import { emitResult } from "../lib/result.js";
import { editorialHash, measureAudio, validReview } from "../lib/review.js";
import { currentIteration, readFindings } from "../lib/store.js";
import { videoJudge } from "../lib/video-judge.js";
import { check } from "./check.js";
import { review } from "./review.js";

function reviewed(slug: string) {
  const it = currentIteration(slug);
  const evidence = validReview(slug, it.dir, it.record.hash);
  if (!it.record.gate?.ok || !evidence || evidence.digest !== it.record.render?.digest) {
    throw new Error("Run ct check and ct review on the current cut and brief first");
  }
  return { it, evidence };
}

async function inspect(slug: string, model?: string) {
  const { it, evidence } = reviewed(slug);
  const { hash, digest, editorial, video } = evidence;
  const file = join(it.dir, video);
  const build = await buildProject(slug, { write: false });
  if (!build.ok || build.hash !== hash || !build.timeline || !build.storyboard) throw new Error("Cannot verify current timeline");
  const { scenes, duration } = build.timeline;
  const audio = await measureAudio(file);
  const shots = inspectShots(scenes, await energyCurve(file), audio.present ? await decodeAudio(file, 16000) : undefined);
  const findings = ["findings.json", "render-findings.json"].flatMap(name => {
    if (!existsSync(join(it.dir, name))) throw new Error("Missing " + name);
    return readFindings(it.dir, name);
  });
  const brief = join(projectDir(slug), "brief.md");
  if (model && existsSync(brief) && lstatSync(brief).isSymbolicLink()) throw new Error("Expected a local brief");
  const creative = model ? await videoJudge(file, model, existsSync(brief) ? readFileSync(brief, "utf8") : "", duration, audio.present) : undefined;
  const result = assess(audio, findings, scenes, build.storyboard.music?.volume, creative);
  if (result.edit?.kind === "duration") {
    const { scene, seconds } = result.edit;
    const target = build.storyboard.scenes.find(s => s.id === scene);
    if (!target || target.span || build.storyboard.bpm || target.duration + seconds > 60 ||
        target.duration + seconds < 1 / build.timeline.fps) delete result.edit;
  }
  const after = reviewed(slug);
  if (after.it.n !== it.n || after.evidence.digest !== digest || after.evidence.editorial !== editorial) throw new Error("Cut or brief changed during critique");
  const launch = build.storyboard.scenes.some(s => s.beats.some(b => b.launch)) ? launchReview(build.storyboard) : undefined;
  const report = { slug, iteration: it.n, hash, digest, editorial, video, shots, launch, ...result };
  writeFileSync(join(it.dir, "critic.json"), JSON.stringify(report, null, 2) + "\n");
  log(`${slug} · ${model ?? "local measurements"} · ${result.issues.length} issue(s) · ${rel(join(it.dir, "critic.json"))}`);
  for (const f of result.issues) log((f.time === undefined ? "" : f.time + "s ") + f.rule + " · " + f.message);
  if (creative) log(JSON.stringify(creative, null, 2));
  if (launch) for (const line of [...launch.benchmarks, ...launch.prompts]) log(line);
  if (result.edit) log("Proposed edit " + JSON.stringify(result.edit));
  return report;
}

type Cut = Awaited<ReturnType<typeof inspect>>;

function candidate(cut: Cut, edit: Edit) {
  const from = projectDir(cut.slug);
  const to = mkdtempSync(projectDir(cut.slug + "-trial-"));
  const slug = basename(to);
  cpSync(from, to, { recursive: true, filter: path => {
    if ([".continuity", "node_modules", ".git"].includes(basename(path))) return false;
    if (lstatSync(path).isSymbolicLink()) throw new Error("Cannot revise linked sources");
    return true;
  } });
  if (sourceHash(slug).combined !== cut.hash || editorialHash(slug) !== cut.editorial) throw new Error("Revision source changed");
  const path = join(to, "storyboard.json");
  const board = JSON.parse(readFileSync(path, "utf8"));
  StoryboardSchema.parse(board);
  if (edit.kind === "volume") board.music.volume = edit.value;
  else {
    const shot = board.scenes.find((s: { id: string }) => s.id === edit.scene);
    if (typeof shot?.duration !== "number" || board.bpm) throw new Error("Retiming a beat grid requires manual review");
    const fps = board.format.fps ?? 30;
    shot.duration = Math.round((shot.duration + edit.seconds) * fps) / fps;
  }
  StoryboardSchema.parse(board);
  writeFileSync(path, JSON.stringify(board, null, 2) + "\n");
  return slug;
}

export const critic: Command = {
  name: "critic",
  summary: "Inspect the reviewed MP4 independently. Optional revision rounds run in separate projects.",
  usage: "ct critic <project> [--rounds 0..3] [--gemini MODEL (uploads video proxies and brief)]",
  flags: { rounds: "number", gemini: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    const rounds = flagNum(a, "rounds") ?? 0;
    const model = flagStr(a, "gemini");
    if (("rounds" in a.flags && !flagStr(a, "rounds")) || !Number.isInteger(rounds) || rounds < 0 || rounds > 3) throw new UsageError("Choose 0–3 revision rounds");
    if ("gemini" in a.flags && !model) throw new UsageError("Specify a Gemini video model");
    const { it, evidence } = reviewed(slug);
    const coverage = readFindings(it.dir, "findings.json").some(f => f.rule === "frame-coverage");
    if (rounds && (!coverage || !it.record.gate?.deep || evidence.video !== "render-draft.mp4")) {
      throw new UsageError("Revision rounds require a deep-checked draft. Final encodes are review-only.");
    }
    const original = await inspect(slug, model);
    let winner = original;
    const trials: { slug: string; edit: Edit; reason: string; digest?: string }[] = [];
    for (let i = 0; i < rounds && winner.edit; i++) {
      const edit = winner.edit;
      const trial = candidate(winner, edit);
      log("Checking isolated revision " + trial);
      const args = { _: [trial], flags: { deep: true } };
      if (await check.run(args) || await review.run(args)) {
        trials.push({ slug: trial, edit, reason: "check or render failed" });
        break;
      }
      const next = await inspect(trial, model);
      const accept = improves(winner, next);
      trials.push({ slug: trial, edit, digest: next.digest, reason: accept ? "improved" : "tie or regression" });
      if (!accept) break;
      winner = next;
    }
    for (const cut of new Set([original, winner])) {
      const current = reviewed(cut.slug);
      if (current.it.n !== cut.iteration || current.evidence.digest !== cut.digest || current.evidence.editorial !== cut.editorial) {
        throw new Error("Cut changed during revisions");
      }
    }
    const result = { original, trials, winner };
    const report = join(it.dir, "revisions.json");
    if (rounds) writeFileSync(report, JSON.stringify(result, null, 2) + "\n");
    emitResult({ ...result, ok: true, selectedProject: winner.slug });
    log(`Technical selection · ${winner.slug} · ${rel(projectDir(winner.slug))}. Original preserved. Creative review, playback and release remain separate.`);
    return 0;
  },
};
