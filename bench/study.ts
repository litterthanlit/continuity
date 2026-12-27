import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { sourceEntries, sourceHash } from "../src/build/hash.js";
import { digest, editorialHash, validReview } from "../src/cli/lib/review.js";
import { iterationDir, readState } from "../src/cli/lib/store.js";
import { PKG_ROOT, PROJECTS_DIR, projectDir } from "../src/paths.js";
import { directionSchema, type Direction } from "../src/themes/direction.js";
import { compare, type Dirs } from "./judge.js";
import { writeScreening } from "./screen.js";

// One authored scene per brief. Each scene implements both profiles with the same
// script, artwork, audio and launch beats. These are not independent model runs.
const studies: [string, Direction["profile"], string][] = [
  ["hush", "cinematic", "Begin wide on the complete tabletop object and go in for the tap."],
  ["voie", "editorial", "Keep a fixed timetable edge and a quieter typographic announcement."],
  ["tinta", "cinematic", "Enter through the picture, with a full-bleed crop and a wider reveal of the palette."],
];

/** Never copy owner history or replace an earlier experiment when the source changes. */
function alternate(brief: string, profile: Direction["profile"], reason: string) {
  const src = projectDir(brief);
  const direction = JSON.parse(readFileSync(join(src, "direction.json"), "utf8"));
  directionSchema.parse(direction);
  if (direction.profile === profile) throw new Error(`${brief} needs two distinct profiles`);
  const stage = mkdtempSync(join(PROJECTS_DIR, "bench-stage-"));
  try {
    for (const name of [...sourceEntries(src), "brief.md", "treatment.md"]) {
      cpSync(join(src, name), join(stage, name), { recursive: true });
    }
    const variant = { ...direction, profile, reason };
    writeFileSync(join(stage, "direction.json"), JSON.stringify(variant, null, 2) + "\n");
    const id = `bench-${brief}-${profile}`;
    const hash = sourceHash(id, stage).combined;
    const matches = (slug: string) => existsSync(projectDir(slug)) &&
      sourceHash(slug).combined === hash && editorialHash(slug) === editorialHash(brief);
    if (matches(id)) return id;
    const slug = existsSync(projectDir(id)) ? id + "-" + hash + "-" + digest(join(src, "brief.md")).slice(0, 8) : id;
    if (matches(slug)) return slug;
    if (existsSync(projectDir(slug))) throw new Error(`Existing study differs at ${slug}`);
    renameSync(stage, projectDir(slug));
    return slug;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function evidence(project: string, dirs: Dirs) {
  const it = readState(project).iterations.at(-1);
  if (!it?.gate?.deep || !it.gate.ok || it.hash !== sourceHash(project).combined || !it.render?.digest || it.render.draft) return;
  const dir = iterationDir(project, it.n);
  const video = resolve(dirs.root, it.render.file);
  if (!video.startsWith(dirs.out + sep) || !existsSync(video) || digest(video) !== it.render.digest) return;
  const review = validReview(project, dir, it.hash);
  if (review?.video !== "render.mp4" || review.digest !== it.render.digest) return;
  const critic = join(dir, "critic.json");
  if (!existsSync(critic)) return;
  const report = JSON.parse(readFileSync(critic, "utf8"));
  if (report.digest !== review.digest || report.editorial !== review.editorial || !report.launch?.plan) return;
  return { project, hash: it.hash, engine: sourceHash(project).engine, gate: it.gate, iterations: it.n,
    editorial: review.editorial, artifactDigest: review.digest, render: it.render.file, technicalPass: true };
}

export function study(dirs: Dirs) {
  const results = [];
  for (const [brief, profile, reason] of studies) {
    const original = sourceHash(brief).combined;
    const alt = alternate(brief, profile, reason);
    for (const [index, project] of [brief, alt].entries()) {
      if (!evidence(project, dirs)) {
        for (const [command, ...args] of [["proof"], ["check", "--deep"], ["render", "--workers", "2"], ["review"], ["critic"]]) {
          const run = spawnSync(process.execPath, ["bin/ct.mjs", command, project, ...args], { cwd: PKG_ROOT, stdio: "inherit" });
          if (run.status !== 0) throw new Error(`Failed ct ${command} ${project}. Fix the cause and rerun the study.`);
        }
      }
      const result = evidence(project, dirs);
      if (!result || sourceHash(brief).combined !== original || editorialHash(project) !== editorialHash(brief)) {
        throw new Error(`Missing or stale evidence for ${project}`);
      }
      if (index && results.at(-1)?.artifactDigest === result.artifactDigest) throw new Error(`Identical renders for ${brief}`);
      results.push({ ...result, brief, trial: index + 1, method: "authored profiles" });
    }
  }

  const run = "study-" + new Date().toISOString().replace(/\D/g, "");
  mkdirSync(dirs.results, { recursive: true });
  writeFileSync(join(dirs.results, run + ".json"), JSON.stringify(results, null, 2) + "\n", { flag: "wx" });
  const { comparison } = compare(dirs, run);
  if (comparison.pairs.some(p => p.missing)) throw new Error("Missing or changed video during packing");
  return { run, comparison: comparison.id, file: writeScreening(dirs, comparison.id, 1) };
}
