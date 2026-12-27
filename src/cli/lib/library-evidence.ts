import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { projectDir } from "../../paths.js";
import { ASPECTS, SceneSchema, StoryboardSchema } from "../../spec/storyboard.js";
import { readAnimatic } from "../commands/animatic.js";
import { UsageError } from "./args.js";
import { assertCurrent, boardArtifact, currentBoardSnapshot, type BoardArtifact } from "./board-artifact.js";
import { reviewStatus } from "./board-decisions.js";
import { loadCampaign, prepareVariant } from "./campaign.js";
import { selectFrames } from "./ffmpeg.js";
import { inspectDelivery } from "./revision-media.js";
import { checkProject, regularFile, reviewedFilm, revisionHash } from "./revision-store.js";

type Excerpt = { board: string; scene: string; from: number; to: number };
class EvidenceError extends UsageError {}
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// Campaign boards belong to the master. Recompute the variant fingerprint in
// verification mode so an edited derivative cannot borrow that approval.
async function approvedBoard(slug: string, board: string) {
  checkProject(slug);
  const format = StoryboardSchema.shape.format.parse(JSON.parse(readFileSync(join(projectDir(slug), "storyboard.json"), "utf8")).format);
  const { aspect, campaign } = format;
  let master = slug;
  if (campaign) {
    const suffix = "-campaign-" + campaign.seconds + "s-" + aspect.replace(":", "x") + "-";
    if (slug.slice(-suffix.length - 12, -12) !== suffix || !/^[a-f0-9]{12}$/.test(slug.slice(-12)))
      throw new EvidenceError("Use the exact delivery slug from ct campaign.");
    master = slug.slice(0, -suffix.length - 12);
    checkProject(master);
    const plan = (await loadCampaign(master)).find(p => p.seconds === campaign.seconds && p.aspect === aspect);
    if (!plan) throw new EvidenceError("Missing campaign cut.");
    prepareVariant(master, plan, undefined, slug);
  }
  const saved = currentBoardSnapshot(master, board);
  if (saved.id !== saved.inputs.slice(0, 8) || saved.seconds !== (campaign?.seconds ?? null) || saved.aspect !== aspect)
    throw new EvidenceError("The board must match the delivery cut and aspect.");
  const a = await boardArtifact(master, campaign?.seconds, aspect);
  if (a.digest !== board) throw new EvidenceError("The board changed. Review it again.");
  return a;
}

function sources(slug: string, a: BoardArtifact, excerpt: Excerpt) {
  assertCurrent(a);
  const status = reviewStatus(a, { scope: "all" });
  const movie = readAnimatic(a);
  if (!status.approved || !status.critique.review || !movie || movie.digest !== status.animatic?.digest)
    throw new EvidenceError("Review and approve the current board and timing animatic before proposing a reference.");
  const { frames, fps, aspect } = a.view.board;
  if (movie.seconds !== (a.view.seconds ?? null) || movie.aspect !== aspect || movie.fps !== fps || movie.frames !== frames ||
      movie.shots.length !== a.panels.length || a.panels.some(({ id, scene, from, to }, i) => {
        const shot = movie.shots[i];
        return shot?.id !== id || shot.scene !== scene || shot.from !== from || shot.to !== to || shot.source === "missing";
      })) throw new EvidenceError("The approved timing animatic does not match the board.");
  // Board panels use inclusive end frames. A single scene may span several panels.
  let covered = excerpt.from;
  for (const p of a.panels) {
    if (p.scene === excerpt.scene && p.from <= covered && p.images.length) covered = Math.max(covered, p.to + 1);
  }
  if (excerpt.to > frames || covered < excerpt.to)
    throw new EvidenceError("Choose an interval wholly inside the named scene, using absolute frames and an exclusive end.");
  const film = reviewedFilm(slug);
  if (film.identity.draft) throw new EvidenceError("Use a final render with current check and review evidence.");
  for (const file of [movie.video, movie.page, movie.manifest]) regularFile(file);
  const key = revisionHash([film.identity, a.slug, a.digest, movie.digest, status.critique.review, status.look, status.panels, status.timing, excerpt]);
  return { key, film, movie };
}

// Select by decoded frame index, without seeking, resampling, reading subtitle
// tracks, or carrying container metadata into a shareable image.
function sample(file: string, picks: number[], width: number, height: number) {
  const size = width * height * 3;
  const bytes = execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
    "-v", "error", "-nostdin", "-xerror", "-threads", "2", "-protocol_whitelist", "file,pipe", "-f", "mov", "-i", file,
    "-map", "0:v:0", "-filter_threads", "1", "-vf", "select='" + selectFrames(picks) + "',scale=" + width + ":" + height + ":flags=lanczos",
    "-fps_mode", "vfr", "-frames:v", String(picks.length), "-pix_fmt", "rgb24", "-threads", "1", "-f", "rawvideo", "pipe:1",
  ], { maxBuffer: 8 << 20, timeout: 90_000, stdio: ["ignore", "pipe", "pipe"] });
  if (bytes.length !== size * picks.length) throw new EvidenceError("Missing frames in the library comparison.");
  return picks.map((_, i) => bytes.subarray(size * i, size * (i + 1)));
}

/**
 * Compare the approved timing study (left) with the actual reviewed film
 * (right). Rows show the first, centre and last frames, dropping repeats.
 * The standalone board-compare HTML is an export of a separate drawing study,
 * so it cannot establish that the operator approved this exact timing.
 */
export async function libraryEvidence(slug: string, { board, scene, from, to }: Excerpt) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(slug) || !/^[a-f0-9]{64}$/.test(board) ||
      !SceneSchema.shape.id.safeParse(scene).success || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || from >= to)
    throw new EvidenceError("Expected a project slug, board digest, scene and nonempty frame interval.");
  const excerpt = { board, scene, from, to };
  try {
    const a = await approvedBoard(slug, board);
    const { key, film, movie } = sources(slug, a, excerpt);
    const shape = ASPECTS[movie.aspect];
    const scale = 640 / Math.max(shape.width, shape.height);
    const width = Math.round(shape.width * scale), height = Math.round(shape.height * scale);
    const mid = Math.floor((from + to) / 2);
    const picks = [...new Set([from, mid, to - 1])];
    const pairs = [movie.video, film.path].map((file, column) => {
      const track = inspectDelivery(file, movie, column === 0 ? "animatic" : "delivery");
      if (track.width * shape.height !== track.height * shape.width)
        throw new EvidenceError("The reviewed media has a different aspect from the board.");
      return sample(file, picks, width, height);
    });
    const raw = { width, height, channels: 3 as const };
    const still = await sharp(pairs[1][picks.indexOf(mid)], { raw }).jpeg({ quality: 90 }).toBuffer();
    const comparison = await sharp({ create: {
      width: 2 * width + 4, height: picks.length * (height + 4) - 4, channels: 3, background: "#171717",
    } }).composite(pairs.flatMap((column, i) => column.map((input, j) => ({
      input, raw, left: i * (width + 4), top: j * (height + 4),
    })))).jpeg({ quality: 90 }).toBuffer();
    if (sources(slug, a, excerpt).key !== key) throw new EvidenceError("Evidence changed while comparing. Reopen the current review.");
    const digest = revisionHash([key, sha(still), sha(comparison)]);
    return { ...excerpt, source: slug, render: film.identity.render, fps: movie.fps, digest, still, comparison };
  } catch (e) {
    // Filesystem, JSON and encoder diagnostics can include private text.
    if (e instanceof EvidenceError) throw e;
    throw new EvidenceError("Current board, animatic or reviewed render evidence is missing, damaged or stale. Check the exact cut and its reviews.");
  }
}
