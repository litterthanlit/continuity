import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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

export type Standing = "current" | "earlier cut" | "brief changed" | "no video reviewed" | "superseded";

export const reviewsDir = (slug: string, n: number) => join(iterationDir(slug, n), "reviews");

const files = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

/**
 * Call it inside `updateState`, which keeps two scores from taking one id. The next id follows the
 * files present, so a critique whose record was never written does not block it.
 */
export function addReview(slug: string, n: number, r: Omit<ReviewRecord, "id" | "critique">, critique?: string): ReviewRecord {
  const dir = reviewsDir(slug, n);
  mkdirSync(dir, { recursive: true });
  const id = String(Math.max(0, ...files(dir).map((f) => parseInt(f, 10) || 0)) + 1).padStart(3, "0");
  const record: ReviewRecord = { id, ...r, critique: critique ? `${id}.md` : null };
  if (critique) writeFileSync(join(dir, `${id}.md`), critique, { flag: "wx" });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
  return record;
}

/** Oldest first. */
export function listReviews(slug: string, n: number): ReviewRecord[] {
  const dir = reviewsDir(slug, n);
  return files(dir)
    .filter((f) => /^\d+\.json$/.test(f))
    .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as ReviewRecord);
}

/** The newest review's critique, never an older one's. Iterations scored by older versions have only `critique.md`. */
export function latestCritique(slug: string, n: number): string | undefined {
  const newest = listReviews(slug, n).at(-1);
  const file = !newest ? join(iterationDir(slug, n), "critique.md") : newest.critique && join(reviewsDir(slug, n), newest.critique);
  return file && existsSync(file) ? readFileSync(file, "utf8") : undefined;
}

/** Whether a review still speaks for what is there now. `newest`: no later review of this iteration. */
export function standing(slug: string, r: ReviewRecord, it: IterationRecord, newest: boolean): Standing {
  if (!newest) return "superseded";
  if (!r.cut) return "no video reviewed";
  if (r.cut.editorial !== editorialHash(slug)) return "brief changed";
  if (r.cut.digest !== it.render?.digest || it.hash !== sourceHash(slug).combined) return "earlier cut";
  return "current";
}
