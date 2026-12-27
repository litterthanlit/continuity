import { lstatSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { stateDir } from "../../paths.js";
import { flagBool, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { currentBoardSnapshot } from "../lib/board-artifact.js";
import { comparisonPage } from "../lib/board-comparison.js";
import type { Command } from "../lib/command.js";
import { log } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { validReview } from "../lib/review.js";
import { iterationDir, readState, statePath } from "../lib/store.js";
import { pastAnimatic } from "./animatic.js";

const stat = (p: string) => lstatSync(p, { throwIfNoEntry: false });

// Comparisons are derivatives. A request must never create a new iteration,
// rerender the film, or silently pick up the regular animatic's timing pointer.
function sources(slug: string, target: string) {
  const movie = pastAnimatic(slug, target);
  if (!movie || movie.study !== "drawn" || movie.seconds !== null)
    throw new UsageError("Use the full digest of an intact ct animatic " + slug + " --drawn study of the master cut.");
  const board = currentBoardSnapshot(slug, movie.boardDigest);
  if (
    board.seconds !== null ||
    board.frames !== movie.frames ||
    board.aspect !== movie.aspect ||
    board.fps !== movie.fps ||
    board.panels.length !== movie.shots.length ||
    board.panels.some(({ id, scene, from, to, status }, i) => {
      const s = movie.shots[i];
      return status !== "drawn" || s?.source !== "planned" || s.id !== id || s.scene !== scene || s.from !== from || s.to !== to;
    })
  )
    throw Error("The drawn study does not match the storyboard.");

  const root = stateDir(slug);
  if (!stat(statePath(slug))?.isFile()) throw Error("Run ct check, ct render and ct review first.");
  const it = readState(slug).iterations.at(-1);
  if (
    !it?.gate?.ok ||
    !Number.isSafeInteger(it.n) ||
    !it.render?.digest ||
    !it.render.file.endsWith(".mp4") ||
    it.hash !== sourceHash(slug).combined
  )
    throw Error("Run a current passing ct check, ct render and ct review first.");
  const dir = iterationDir(slug, it.n);
  const name = it.render.draft ? "render-draft.mp4" : "render.mp4";
  if (
    ![root, join(root, "iterations"), dir].every((p) => stat(p)?.isDirectory()) ||
    ![name, "review.json"].every((f) => stat(join(dir, f))?.isFile()) ||
    ["render.mp4", "render-draft.mp4"].some((f) => stat(join(dir, f))?.isSymbolicLink())
  )
    throw Error("Run ct review on regular, local MP4 evidence.");
  const review = validReview(slug, dir, it.hash);
  if (!review || review.video !== name || review.digest !== it.render.digest)
    throw Error("The film or brief changed. Run ct review on the current render.");
  return { dir, movie, video: join(dir, name), digest: review.digest, draft: it.render.draft, iteration: it.n };
}

export async function compareBoard(slug: string, target: string, format: "mp4" | "webm" = "mp4") {
  const { dir, movie, video, digest, draft, iteration } = sources(slug, target);
  const dest = mkdtempSync(join(dir, "board-compare-"));
  const page = join(dest, "index.html");
  try {
    const scratch = mkdtempSync(join(dest, ".encode-"));
    const html = await comparisonPage(scratch, slug, movie, video, draft, format);
    rmSync(scratch, { recursive: true, force: true });
    const temp = join(dest, ".index.html");
    writeFileSync(temp, html, { flag: "wx", mode: 0o600 });
    const current = sources(slug, target);
    if (current.iteration !== iteration || current.digest !== digest || current.video !== video)
      throw Error("The review changed during comparison. Open the latest film and try again.");
    renameSync(temp, page);
    return {
      ok: true,
      page,
      format,
      iteration,
      draft,
      renderDigest: digest,
      boardDigest: movie.boardDigest,
      animatic: target,
      frames: movie.frames,
      fps: movie.fps,
      aspect: movie.aspect,
    };
  } catch (error) {
    rmSync(dest, { recursive: true, force: true });
    throw error;
  }
}

export const boardCompare: Command = {
  name: "board-compare",
  summary: "Compare a drawn animatic with the reviewed MP4 in one offline frame player.",
  usage: "ct board-compare <project> --animatic <drawn-study-digest> [--format mp4|webm] [--json]",
  flags: { animatic: "string", format: "string", json: "boolean" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a),
      target = flagStr(a, "animatic");
    if (!target) throw new UsageError("Pass --animatic with the digest printed by ct animatic " + slug + " --drawn.");
    const format = flagStr(a, "format") ?? "mp4";
    if (format !== "mp4" && format !== "webm") throw new UsageError("Choose --format mp4 or webm for the embedded video.");
    const result = await compareBoard(slug, target, format);
    emitResult(result);
    if (flagBool(a, "json")) log(JSON.stringify(result, null, 2));
    else {
      log((result.draft ? "Draft" : "Film") + " and drawings · " + result.frames + " frames · " + result.fps + " fps");
      log(result.page);
      log("Contains both pictures and the film soundtrack when present. Review the original MP4 for sign-off.");
    }
    return 0;
  },
};
