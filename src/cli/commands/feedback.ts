/** `ct feedback`: what the owner said about a film, kept byte for byte (docs/decisions/0013). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sourceHash } from "../../build/hash.js";
import { projectDir, rel } from "../../paths.js";
import { nearest } from "../../spec/nearest.js";
import { flagNum, flagStr, requireSlug, UsageError } from "../lib/args.js";
import { pastBoard } from "../lib/board-artifact.js";
import type { Command } from "../lib/command.js";
import { appendDecision, feedbackOf, readDecisions, type Feedback } from "../lib/decisions.js";
import { LINE_BREAK, log, ok, printable, warn } from "../lib/log.js";
import { emitResult } from "../lib/result.js";
import { iterationForHash, updateState, withStateLock } from "../lib/store.js";
import { readWords } from "../lib/words.js";

export const feedback: Command = {
  name: "feedback",
  summary: "Save what the owner said about a film, word for word, against the cut on screen; without words, list what is saved.",
  usage:
    'ct feedback <project> [(--words="…" | --file <path|->) [--scene id | --board digest [--panel id] | --animatic digest] [--at seconds]]',
  flags: { words: "string", file: "string", scene: "string", at: "number", board: "string", panel: "string", animatic: "string" },
  positionals: 1,
  async run(a) {
    const slug = requireSlug(a);
    if (!existsSync(projectDir(slug))) throw new UsageError(`no project at ${rel(projectDir(slug))}`);
    const typed = flagStr(a, "words");
    const file = flagStr(a, "file");
    const scene = flagStr(a, "scene");
    const time = flagNum(a, "at");
    const board = flagStr(a, "board"),
      panel = flagStr(a, "panel"),
      animatic = flagStr(a, "animatic");
    const planning = board !== undefined || panel !== undefined || animatic !== undefined;
    if (planning && scene !== undefined) throw new UsageError("use --panel with --board instead of --scene for planning feedback");
    if (panel !== undefined && board === undefined) throw new UsageError("--panel needs --board <digest>");
    if (board !== undefined && animatic !== undefined) throw new UsageError("give either --board or --animatic");
    if (typed !== undefined && file !== undefined) throw new UsageError("give --words or --file, not both");
    if (typed === undefined && file === undefined) {
      if (planning) throw new UsageError("give --words or --file with a planning target");
      if (scene !== undefined || time !== undefined)
        throw new UsageError("--scene and --at say what words are about: give --words or --file");
      return list(slug);
    }
    if (time !== undefined && time < 0) throw new UsageError(`--at is a time in the film, 0 or later, got "${a.flags.at}"`);
    if (scene !== undefined) requireScene(slug, scene);
    const words = typed ?? (await readWords("file", file!));
    if (!words.trim()) throw new UsageError("the feedback is blank");
    if (planning) {
      // Bind even late feedback to the exact evidence the owner saw. No production state is created.
      let target: NonNullable<Feedback["planning"]>;
      let frames: number, fps: number;
      if (animatic !== undefined) {
        if (!/^[a-f0-9]{64}$/.test(animatic)) throw new UsageError("Use the full animatic digest");
        const { pastAnimatic } = await import("./animatic.js");
        const saved = pastAnimatic(slug, animatic);
        if (!saved) throw new UsageError("No matching animatic for this project");
        target = { board: saved.boardDigest, animatic };
        ({ frames, fps } = saved);
      } else {
        const saved = pastBoard(slug, board!);
        const p = saved.panels.find((p) => p.id === panel);
        if (panel !== undefined && !p) throw new UsageError("No such panel on the specified board");
        if (p && time !== undefined && (time < p.from / saved.fps || time >= (p.to + 1) / saved.fps))
          throw new UsageError("--at is outside this panel");
        target = { board: saved.digest, panel, rev: p?.rev };
        ({ frames, fps } = saved);
      }
      if (time !== undefined && time >= frames / fps) throw new UsageError("--at is outside this cut");
      const { id } = withStateLock(slug, () => appendDecision(slug, { kind: "feedback", by: "owner", words, time, planning: target }));
      emitResult({ id, time, planning: target, iteration: null });
      ok("saved " + id + " against " + (animatic ?? board));
      return 0;
    }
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

const about = (f: Feedback) =>
  [
    f.id,
    f.at,
    f.cut && `#${f.cut.iteration}`,
    f.planning?.animatic ?? f.planning?.board,
    f.planning?.panel,
    f.scene,
    f.time !== undefined && `${f.time}s`,
  ]
    .filter(Boolean)
    .join(" · ");

function list(slug: string) {
  const { decisions, damaged } = readDecisions(slug);
  const all = feedbackOf(decisions);
  // MCP clients see planning targets, never the owner's planning notes.
  const redact = process.env.CT_MCP === "1";
  emitResult({ feedback: all.map((f) => (redact && f.planning ? { ...f, words: undefined } : f)) });
  for (const line of damaged) warn(`decisions.jsonl: line ${line} is unreadable and was left out`);
  if (!all.length) log("no feedback saved yet");
  for (const f of all)
    log([printable(about(f)), ...(redact && f.planning ? [] : f.words.split(LINE_BREAK)).map((l) => "    " + printable(l))].join("\n"));
  return 0;
}
