import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { editorialHash, type Playback } from "./review.js";
import { iterationDir, type IterationRecord } from "./store.js";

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
  note?: string;
  /** The video judged, when the `ct review` evidence was valid. */
  cut?: { digest: string; editorial: string; draft: boolean };
  /** File name beside the record. */
  critique: string | null;
}

/** What readers of a record rely on. Anything else counts as damaged. */
function isRecord(r: unknown): r is ReviewRecord {
  const x = r as Partial<ReviewRecord> | null;
  return typeof x?.id === "string" && typeof x.scores?.mean === "number" && (x.critique === null || typeof x.critique === "string");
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
function publish(dir: string, name: string, text: string) {
  const tmp = join(dir, `.tmp-${randomUUID()}`);
  try {
    writeFileSync(tmp, text, { flag: "wx" });
    try {
      linkSync(tmp, join(dir, name));
    } catch (e) {
      if (!NO_LINKS.includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
      writeFileSync(join(dir, name), text, { flag: "wx" });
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
  if (critique) publish(dir, `${id}.md`, critique);
  publish(dir, `${id}.json`, JSON.stringify(record, null, 2) + "\n");
  return record;
}

/**
 * The records that can be read, oldest first, and the ids of those that cannot. `latest` is the
 * newest review, undefined when it is one of the damaged ones: an older one does not stand in.
 */
export function readReviews(slug: string, n: number): { records: ReviewRecord[]; damaged: string[]; latest?: ReviewRecord } {
  const dir = reviewsDir(slug, n);
  const records: ReviewRecord[] = [];
  const damaged: string[] = [];
  let latest: ReviewRecord | undefined;
  for (const f of files(dir).filter((f) => /^\d+\.json$/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10))) {
    let r: unknown;
    try {
      r = JSON.parse(readFileSync(join(dir, f), "utf8"));
    } catch {
      /* unreadable, or not JSON */
    }
    latest = isRecord(r) ? r : undefined;
    if (latest) records.push(latest);
    else damaged.push(f.slice(0, -".json".length));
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
export function standing(slug: string, r: ReviewRecord, it: IterationRecord, newest: boolean): Standing {
  if (!newest) return "superseded";
  if (!r.cut) return "no video reviewed";
  if (r.cut.editorial !== editorialHash(slug)) return "brief changed";
  if (r.cut.digest !== it.render?.digest || it.hash !== sourceHash(slug).combined) return "earlier cut";
  return "current";
}
