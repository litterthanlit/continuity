/**
 * The creative record: `.continuity/decisions.jsonl`, one decision per line, only ever appended
 * to (docs/decisions/0013). Git ignores it: the words in it are private.
 */
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { stateDir } from "../../paths.js";
import { verifyPrivateFile } from "./private-files.js";
import { readState } from "./store.js";

const cut = z.object({ iteration: z.number(), hash: z.string(), digest: z.string().optional() });
const pick = z.object({
  id: z.string(),
  at: z.string(),
  kind: z.literal("pick"),
  /** unknown: recorded before this log existed. */
  by: z.enum(["owner", "agent", "unknown"]),
  options: z.tuple([cut, cut]),
  outcome: z.enum(["a", "b", "tie", "neither", "later"]),
  /** null: explicitly not given. */
  words: z.string().nullable(),
});

const feedback = z.object({
  id: z.string(),
  at: z.string(),
  kind: z.literal("feedback"),
  by: z.literal("owner"),
  /** Exactly as typed. */
  words: z.string(),
  scene: z.string().optional(),
  /** Seconds in the film, as the owner gave them. */
  time: z.number().optional(),
  /** Planning targets are independent of production iterations, even when both exist. */
  planning: z.object({
    board: z.string().regex(/^[0-9a-f]{64}$/),
    panel: z.string().optional(),
    rev: z.string().nullable().optional(),
    animatic: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  }).optional(),
  /** The iteration whose sources were current, when there was one. */
  cut: cut.optional(),
});
// A choice between stories precedes production. It has no cut or board approval.
const concept = z.strictObject({
  id: z.string(),
  at: z.string(),
  kind: z.literal("concept"),
  by: z.enum(["owner", "agent"]),
  comparison: z.string().regex(/^[0-9a-f]{64}$/),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  review: z.string().regex(/^[0-9a-f]{64}$/),
  choice: z.string().regex(/^[a-z][a-z0-9-]*$/),
  words: z.string().max(1000).refine(s => !!s.trim()),
});
const decision = z.discriminatedUnion("kind", [pick, feedback, concept]);

export type Who = Pick["by"];
export type Cut = z.infer<typeof cut>;
export type Pick = z.infer<typeof pick>;
export type Feedback = z.infer<typeof feedback>;
export type Decision = z.infer<typeof decision>;
type Draft = Omit<Pick, "id" | "at"> | Omit<Feedback, "id" | "at"> | Omit<z.infer<typeof concept>, "id" | "at">;

const logPath = (slug: string) => join(stateDir(slug), "decisions.jsonl");
const logText = (slug: string) => (existsSync(logPath(slug)) ? readFileSync(logPath(slug), "utf8") : "");

export const picksOf = (all: Decision[]) => all.filter((d) => d.kind === "pick");
export const feedbackOf = (all: Decision[]) => all.filter((d) => d.kind === "feedback");

/** The iteration a pick chose; null for a tie, neither or later. */
export const winnerOf = (p: Pick): number | null => (p.outcome === "a" ? p.options[0].iteration : p.outcome === "b" ? p.options[1].iteration : null);

/**
 * Call it inside `updateState`, whose lock keeps two decisions from taking one id. The id counts
 * the lines in the log, readable or not, so a damaged one is never reused.
 */
export function appendDecision<T extends Draft>(slug: string, d: T): T & { id: string; at: string } {
  mkdirSync(stateDir(slug), { recursive: true });
  const file = logPath(slug);
  // An append must never follow a link to a shared file, even when the log name is ignored.
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error("decisions.jsonl must be a regular file with no other links");
  verifyPrivateFile(file);
  const text = logText(slug);
  const torn = text !== "" && !text.endsWith("\n");
  const lines = text.split("\n").length - (torn ? 0 : 1);
  const record = { id: `d${lines + 1}`, at: new Date().toISOString(), ...d };
  // JSON leaves U+2028 and U+2029 raw, and some line readers split on them.
  const line = JSON.stringify(record).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  // One write. After a line that was cut short, start a new one so only that line is lost.
  appendFileSync(file, (torn ? "\n" : "") + line + "\n", { mode: 0o600 });
  return record;
}

/** Every decision, oldest first, and the 1-based numbers of the lines that cannot be read. */
export function readDecisions(slug: string): { decisions: Decision[]; damaged: number[] } {
  const state = readState(slug);
  const cutOf = (n: number): Cut => ({ iteration: n, hash: state.iterations.find((i) => i.n === n)?.hash ?? "" });
  // Verdicts from before the log stay in state.json: read here, never moved.
  const decisions: Decision[] = state.verdicts.map((v, i) => ({
    id: `v${i + 1}`,
    at: v.at,
    kind: "pick",
    by: "unknown",
    options: [cutOf(v.a), cutOf(v.b)],
    outcome: v.winner === v.a ? "a" : "b",
    words: v.reason?.trim() ? v.reason : null,
  }));
  const damaged: number[] = [];
  logText(slug)
    .split("\n")
    .forEach((line, i) => {
      if (!line.trim()) return;
      let value: unknown;
      try {
        value = JSON.parse(line);
      } catch {
        value = undefined;
      }
      const parsed = decision.safeParse(value);
      if (parsed.success) decisions.push(parsed.data);
      else damaged.push(i + 1);
    });
  return { decisions, damaged };
}
