/** `ct feedback`: what the owner said about a film, kept byte for byte (docs/decisions/0013). */
import { isUtf8 } from "node:buffer";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buffer } from "node:stream/consumers";
import { sourceHash } from "../../build/hash.js";
import { projectDir, rel } from "../../paths.js";
import { nearest } from "../../spec/nearest.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import type { Command } from "../lib/command.js";
import { appendDecision, feedbackOf, readDecisions, type Feedback } from "../lib/decisions.js";
import { log, ok, warn } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { iterationForHash, updateState } from "../lib/store.js";

export const feedback: Command = {
  name: "feedback",
  summary: "Save what the owner said about a film, word for word, against the cut on screen; without words, list what is saved.",
  usage: "ct feedback <project> [(--words=\"…\" | --file <path|->) [--scene id] [--at seconds]]",
  flags: { words: "string", file: "string", scene: "string", at: "number" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    if (!existsSync(projectDir(slug))) throw new UsageError(`no project at ${rel(projectDir(slug))}`);
    const typed = flagStr(a, "words");
    const file = flagStr(a, "file");
    const scene = flagStr(a, "scene");
    const time = flagNum(a, "at");
    if (typed !== undefined && file !== undefined) throw new UsageError("give --words or --file, not both");
    if (typed === undefined && file === undefined) {
      if (scene !== undefined || time !== undefined) throw new UsageError("--scene and --at say what words are about: give --words or --file");
      return list(slug);
    }
    if (time !== undefined && time < 0) throw new UsageError(`--at is a time in the film, 0 or later, got "${a.flags.at}"`);
    if (scene !== undefined) requireScene(slug, scene);
    const words = typed ?? (await readWords(file!));
    if (!words.trim()) throw new UsageError("the feedback is blank");
    // Under the state lock, which keeps ids unique. The state itself is left as it is.
    const saved = updateState(slug, (state) => {
      const it = iterationForHash(state, sourceHash(slug).combined);
      const cut = it && { iteration: it.n, hash: it.hash, digest: it.render?.digest };
      const record = appendDecision(slug, { kind: "feedback", by: "owner", words, scene, time, cut });
      return { record, total: feedbackOf(readDecisions(slug).decisions).length };
    });
    const { id, cut } = saved.record;
    emitResult({ id, words, scene, time, iteration: cut?.iteration ?? null, total: saved.total });
    ok(`saved ${id}${cut ? `, about iteration #${cut.iteration}` : " (the sources match no recorded iteration)"}`);
    return 0;
  },
};

/** The text of `--file` (`-` is stdin), without the one newline a heredoc adds. */
async function readWords(file: string): Promise<string> {
  if (file === "-" && process.stdin.isTTY) throw new UsageError("--file - reads the words from a pipe or heredoc, and stdin is a terminal");
  let bytes: Buffer;
  try {
    // The stream, not readFileSync(0), which can fail with EAGAIN on a pipe (see `score`).
    bytes = file === "-" ? await buffer(process.stdin) : readFileSync(file);
  } catch (e) {
    throw new UsageError(`cannot read --file ${file}: ${(e as Error).message}`);
  }
  // Decoding would put a replacement character where the bytes were.
  if (!isUtf8(bytes)) throw new UsageError(`--file ${file} is not valid UTF-8: save it as UTF-8, so the words are kept as typed`);
  const text = bytes.toString("utf8");
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

/** Read from the raw JSON: a storyboard that does not yet validate still names its scenes. */
function requireScene(slug: string, scene: string) {
  let ids: string[];
  try {
    const raw = JSON.parse(readFileSync(join(projectDir(slug), "storyboard.json"), "utf8")) as { scenes: { id: string }[] };
    ids = raw.scenes.map((s) => String(s.id));
  } catch (e) {
    throw new Error(`cannot read storyboard.json to check --scene: ${(e as Error).message}`);
  }
  if (ids.includes(scene)) return;
  const meant = nearest(scene, ids);
  throw new UsageError(`no scene "${scene}" in storyboard.json${meant ? ` (did you mean "${meant}"?)` : ""}`);
}

const about = (f: Feedback) => [f.id, f.at, f.cut && `#${f.cut.iteration}`, f.scene, f.time !== undefined && `${f.time}s`].filter(Boolean).join(" · ");

function list(slug: string) {
  const { decisions, damaged } = readDecisions(slug);
  const all = feedbackOf(decisions);
  emitResult({ feedback: all });
  for (const line of damaged) warn(`decisions.jsonl: line ${line} is unreadable and was left out`);
  if (!all.length) log("no feedback saved yet");
  for (const f of all) log(`${about(f)}\n${f.words.replace(/^/gm, "    ")}`);
  return 0;
}
