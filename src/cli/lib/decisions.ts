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

export type Who = Pick["by"];
export type Cut = z.infer<typeof cut>;
export type Pick = z.infer<typeof pick>;
export type Decision = Pick;

const logPath = (slug: string) => join(stateDir(slug), "decisions.jsonl");
const logText = (slug: string) => (existsSync(logPath(slug)) ? readFileSync(logPath(slug), "utf8") : "");

/** The iteration a pick chose; null for a tie, neither or later. */
export const winnerOf = (p: Pick): number | null => (p.outcome === "a" ? p.options[0].iteration : p.outcome === "b" ? p.options[1].iteration : null);

/**
 * Call it inside `updateState`, whose lock keeps two decisions from taking one id. The id counts
 * the lines in the log, readable or not, so a damaged one is never reused.
 */
export function appendDecision(slug: string, d: Omit<Pick, "id" | "at">): Pick {
  mkdirSync(stateDir(slug), { recursive: true });
  const file = logPath(slug);
  // An append must never follow a link to a shared file, even when the log name is ignored.
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error("decisions.jsonl must be a regular file with no other links");
  verifyPrivateFile(file);
  const text = logText(slug);
  const torn = text !== "" && !text.endsWith("\n");
  const lines = text.split("\n").length - (torn ? 0 : 1);
  const record: Pick = { id: `d${lines + 1}`, at: new Date().toISOString(), ...d };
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
      const parsed = pick.safeParse(value);
      if (parsed.success) decisions.push(parsed.data);
      else damaged.push(i + 1);
    });
  return { decisions, damaged };
}
