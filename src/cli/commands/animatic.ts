import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { buildDir, stateDir } from "../../paths.js";
import { animaticPage } from "../lib/animatic-page.js";
import { animaticPlan, type AnimaticPlan } from "../lib/animatic-plan.js";
import { encodeAnimatic } from "../lib/animatic-render.js";
import { flagBool, flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { assertCurrent, boardArtifact, type BoardArtifact } from "../lib/board-artifact.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { digest } from "../lib/review.js";

const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });
function folder(slug: string) {
  const root = join(stateDir(slug), "animatics");
  for (const dir of [stateDir(slug), root]) {
    const info = stat(dir);
    if (info && !info.isDirectory()) throw Error("Animatic storage requires real directories");
  }
  return root;
}

const files = (dir: string) => ({
  video: join(dir, "animatic.mp4"),
  page: join(dir, "index.html"),
  manifest: join(dir, "animatic.json"),
});

function identity(dir: string) {
  const hash = createHash("sha256");
  for (const path of Object.values(files(dir))) {
    if (!stat(path)?.isFile()) throw Error("Expected a regular animatic file");
    hash.update(digest(path));
  }
  return hash.digest("hex");
}

type Animatic = AnimaticPlan & ReturnType<typeof files> & { digest: string };

/** Look up the exact old evidence, never today's re-edit. */
export function pastAnimatic(slug: string, target: string): Animatic | undefined {
  if (!/^[a-f0-9]{64}$/.test(target)) return;
  const dir = join(folder(slug), target);
  if (!stat(dir)?.isDirectory()) return;
  try {
    if (identity(dir) !== target) return;
    const plan = JSON.parse(readFileSync(files(dir).manifest, "utf8")) as AnimaticPlan;
    if (plan.version !== 1 || !/^[a-f0-9]{64}$/.test(plan.boardDigest)) return;
    return { ...plan, ...files(dir), digest: target };
  } catch {
    return;
  }
}

export function readAnimatic(a: BoardArtifact): Animatic | undefined {
  const pointer = join(folder(a.slug), a.digest + ".json");
  if (!stat(pointer)?.isFile()) return;
  const target = JSON.parse(readFileSync(pointer, "utf8"));
  const result = typeof target === "string" && pastAnimatic(a.slug, target);
  if (!result || result.study || result.boardDigest !== a.digest)
    throw Error("Animatic evidence changed. Run ct animatic and review it again.");
  return result;
}

export async function renderAnimatic(a: BoardArtifact, options: { drawn?: boolean } = {}): Promise<Animatic> {
  const root = folder(a.slug);
  mkdirSync(root, { recursive: true });
  const tmp = mkdtempSync(join(root, ".animatic-"));
  const dir = join(tmp, "evidence");
  const scratch = buildDir(a.slug + "~" + basename(tmp));
  try {
    mkdirSync(dir);
    const plan = animaticPlan(a, options);
    const { video, page, manifest } = files(dir);
    await encodeAnimatic(a, plan, scratch, video);
    writeFileSync(page, animaticPage(plan));
    writeFileSync(manifest, JSON.stringify(plan, null, 2) + "\n");
    const id = identity(dir);
    const destination = join(root, id);
    assertCurrent(a);
    // Identical concurrent renders can share the immutable evidence. Publish the
    // pointer only after all three files are in place and the inputs still match.
    try {
      renameSync(dir, destination);
    } catch (e) {
      if (!pastAnimatic(a.slug, id)) throw e;
    }
    // Keep comparisons addressable by digest without changing timing evidence.
    if (!plan.study) {
      const pointer = join(tmp, "current.json");
      writeFileSync(pointer, JSON.stringify(id));
      renameSync(pointer, join(root, a.digest + ".json"));
    }
    return { ...plan, ...files(destination), digest: id };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(tmp, { recursive: true, force: true });
  }
}

export const animatic: Command = {
  name: "animatic",
  summary: "Play the storyboard in time with a silent draft MP4 and an offline frame player.",
  usage: "ct animatic <project> [--cut 15] [--aspect 9:16] [--drawn] [--json] | --snapshot <digest> [--json]",
  flags: { cut: "number", aspect: "string", drawn: "boolean", snapshot: "string", json: "boolean" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a), cut = flagNum(a, "cut"), aspect = flagStr(a, "aspect"), target = flagStr(a, "snapshot");
    if (target !== undefined && (cut !== undefined || aspect !== undefined))
      throw new UsageError("--snapshot identifies the cut and aspect already");
    const drawn = flagBool(a, "drawn");
    if (target !== undefined && drawn) throw new UsageError("--drawn builds a new study. Use --snapshot on its own to reopen one.");
    const movie = target === undefined
      ? await renderAnimatic(await boardArtifact(slug, cut, aspect), { drawn })
      : pastAnimatic(slug, target);
    if (!movie) throw new UsageError("No matching intact animatic snapshot for this project");
    const result = { ...movie, ok: true };
    emitResult(result);
    if (flagBool(a, "json")) log(JSON.stringify(result, null, 2));
    else {
      log("Silent animatic · " + result.frames + " frames · " + result.fps + " fps · " + result.aspect);
      for (const warning of result.warnings) log(warning);
      log(result.page);
      log(result.video);
      log("Animatic " + result.digest);
    }
    return 0;
  },
};
