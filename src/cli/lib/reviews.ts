import { randomUUID } from "node:crypto";
import { existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { WORK_ROOT } from "../../paths.js";
import { digest, editorialHash, validReview, type Playback } from "./review.js";
import { verifyPrivateFile } from "./private-files.js";
import { iterationDir, readState, type IterationRecord } from "./store.js";

/** One critique of one iteration. Written once: nothing ever rewrites it. */
export interface ReviewRecord {
  /** "001", "002"… per iteration. */
  id: string;
  at: string;
  iteration: number;
  hash: string;
  /** The five axes and their mean. */
  scores: Record<string, number>;
  playback?: Playback;
  /** This cut opted into the launch critique at storyboard time. */
  launch?: true;
  note?: string;
  /** The video judged, when the `ct review` evidence was valid. */
  cut?: { digest: string; editorial: string; draft: boolean };
  /** File name beside the record. */
  critique: string | null;
}

/** What readers of a record rely on. Anything else counts as damaged. */
function isRecord(r: unknown, id: string, n: number, hash: string | undefined): r is ReviewRecord {
  const x = r as Partial<ReviewRecord> | null;
  if (!hash || x?.id !== id || x.iteration !== n || x.hash !== hash || typeof x.at !== "string") return false;
  if (Number(id) < 1 || String(Number(id)).padStart(3, "0") !== id) return false;
  if (x.critique !== null && x.critique !== `${id}.md`) return false;
  if (x.cut !== undefined && (typeof x.cut?.digest !== "string" || typeof x.cut.editorial !== "string" || typeof x.cut.draft !== "boolean")) return false;
  return typeof x.scores?.mean === "number";
}

export type Standing = "current" | "earlier cut" | "brief changed" | "no video reviewed" | "superseded";

export const reviewsDir = (slug: string, n: number) => join(iterationDir(slug, n), "reviews");

const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

/** How `linkSync` refuses on a disk without hard links (exFAT, some network mounts). */
const NO_LINKS = ["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"];

/**
 * Written beside its place, then linked into it: never seen half written, and never replaces a file.
 * Without hard links it is created in place, still never over another; a half record reads as damaged.
 */
function publish(file: string, tmp: string, text: string) {
  try {
    writeFileSync(tmp, text, { flag: "wx", mode: 0o600 });
    try {
      linkSync(tmp, file);
    } catch (e) {
      if (!NO_LINKS.includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      writeFileSync(file, text, { flag: "wx", mode: 0o600 });
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}

/**
 * Call it inside `updateState`, which keeps two scores from taking one id. The next id follows the
 * files present, so a critique whose record was never written does not block it. A crash before
 * state.json is written leaves the record ahead of the iteration's scores until the next score.
 */
export function addReview(slug: string, n: number, r: Omit<ReviewRecord, "id" | "critique">, critique?: string): ReviewRecord {
  const dir = reviewsDir(slug, n);
  mkdirSync(dir, { recursive: true });
  const id = String(Math.max(0, ...files(dir).map((f) => parseInt(f, 10) || 0)) + 1).padStart(3, "0");
  const record: ReviewRecord = { id, ...r, critique: critique ? `${id}.md` : null };
  // Verify both files before publishing either. A refusal must leave no orphaned critique.
  const json = join(dir, `${id}.json`);
  const jsonTmp = join(dir, `.tmp-${randomUUID()}`);
  verifyPrivateFile(json, jsonTmp);
  if (critique) {
    const md = join(dir, `${id}.md`);
    const mdTmp = join(dir, `.tmp-${randomUUID()}`);
    verifyPrivateFile(md, mdTmp);
    publish(md, mdTmp, critique);
  }
  publish(json, jsonTmp, JSON.stringify(record, null, 2) + "\n");
  return record;
}

/**
 * The records that can be read, oldest first, and the ids of those that cannot. `latest` is the
 * newest review, undefined when it is one of the damaged ones: an older one does not stand in.
 */
export function readReviews(slug: string, n: number, hash = readState(slug).iterations.find((it) => it.n === n)?.hash): { records: ReviewRecord[]; damaged: string[]; latest?: ReviewRecord } {
  const dir = reviewsDir(slug, n);
  const records: ReviewRecord[] = [];
  const damaged: string[] = [];
  let latest: ReviewRecord | undefined;
  for (const f of files(dir).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    let r: unknown;
    try {
      const path = join(dir, f);
      if (lstatSync(path).isFile()) r = JSON.parse(readFileSync(path, "utf8"));
    } catch {
      /* unreadable, or not JSON */
    }
    const id = f.slice(0, -".json".length);
    latest = isRecord(r, id, n, hash) ? r : undefined;
    if (latest) records.push(latest);
    else damaged.push(id);
  }
  return { records, damaged, latest };
}

const SECONDS = String.raw`\d+(\.\d+)?(\s*[-–—]\s*\d+(\.\d+)?)?`;
/** 00:01.20, @1.2, @2–3s, at 1.2s or (1.20s): a bare "1.2s" is as likely a duration. */
const TIMECODE = new RegExp(
  [
    String.raw`\b\d{1,2}:\d{2}(\.\d+)?\b`,
    String.raw`@\s*${SECONDS}s?(?![a-z0-9]|\.\d)`,
    String.raw`\bat\s+${SECONDS}s\b`,
    String.raw`\(\s*${SECONDS}s\)`,
  ].join("|"),
  "i",
);

/** A line, or a table row's first cell, that opens with `word` behind any markdown or marks. */
const opens = (word: string) => new RegExp(String.raw`^(?:[^\S\r\n\u2028\u2029]|[>#*_|•·+-]|\d+[.)]|\[[ x]\]|\p{Extended_Pictographic}|\uFE0F)*${word}(?![a-z])`, "imu");

/** What a critique lacks to be worth keeping. A warning, never a refusal. */
export function critiqueGaps(markdown: string | undefined): string[] {
  if (!markdown?.trim()) return ["no critique"];
  const gaps: string[] = [];
  if (!TIMECODE.test(markdown)) gaps.push("no timecodes");
  if (!opens("strongest").test(markdown)) gaps.push("no strongest moment");
  if (!opens("keep").test(markdown)) gaps.push("nothing to keep");
  return gaps;
}

export const listReviews = (slug: string, n: number): ReviewRecord[] => readReviews(slug, n).records;

export type CritiqueProblem = "missing" | "unreadable";

/** A critique file's text, or why there is none to show. A broken file is named, never thrown. */
export function readCritique(file: string): { text?: string; problem?: CritiqueProblem } {
  try {
    if (!lstatSync(file).isFile()) return { problem: "unreadable" };
    return { text: readFileSync(file, "utf8") };
  } catch (e) {
    return { problem: (e as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable" };
  }
}

/** The newest review's critique, never an older one's. Iterations scored by older versions have only `critique.md`. */
export function findLatestCritique(slug: string, n: number): { text?: string; problem?: CritiqueProblem; review?: string } {
  const { records, damaged, latest } = readReviews(slug, n);
  if (!records.length && !damaged.length) {
    const legacy = readCritique(join(iterationDir(slug, n), "critique.md"));
    return legacy.problem === "missing" ? {} : legacy;
  }
  return latest?.critique ? { ...readCritique(join(reviewsDir(slug, n), latest.critique)), review: latest.id } : {};
}

export const latestCritique = (slug: string, n: number) => findLatestCritique(slug, n).text;

/** Whether a review still speaks for what is there now. `newest`: no later review of this iteration. */
export function standing(slug: string, r: ReviewRecord, it: IterationRecord, newest: boolean, currentHash?: string): Standing {
  if (!newest) return "superseded";
  if (!r.cut) return "no video reviewed";
  if (r.cut.editorial !== editorialHash(slug)) return "brief changed";
  if (r.iteration !== it.n || r.hash !== it.hash || r.cut.digest !== it.render?.digest || r.cut.draft !== it.render.draft) return "earlier cut";
  if (it.hash !== (currentHash ?? sourceHash(slug).combined)) return "earlier cut";
  // A state digest alone cannot detect a replaced review copy or delivery file.
  try {
    const dir = iterationDir(slug, it.n);
    const evidence = validReview(slug, dir, it.hash);
    if (!evidence || evidence.digest !== r.cut.digest || (evidence.video === "render-draft.mp4") !== r.cut.draft) return "earlier cut";
    const output = resolve(WORK_ROOT, it.render.file);
    if (output !== join(dir, evidence.video) && digest(output) !== r.cut.digest) return "earlier cut";
    return "current";
  } catch {
    // Missing or unreadable evidence must not hide the rest of the history.
    return "earlier cut";
  }
}
