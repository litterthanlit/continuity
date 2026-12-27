/**
 * The bench's blind judging: pairs videos of two runs, packs them without names, stores a person's
 * picks and states the odds of luck. Every directory is passed in; importing this does nothing.
 *
 *   <results>/<cmp>.json          the comparison (which runs, which pairs), without the A/B answer
 *   <results>/<cmp>.picks.jsonl   the picks, written once by the reveal: it closes the comparison
 *   <out>/judge/<cmp>/            the packs: all that is shown to a judge
 *   <out>/judge-keys/<cmp>/       which video is which, and until the reveal one file per pick: never share
 *   <out>/judge-notes/<cmp>.jsonl private notes
 */
import { randomInt } from "node:crypto";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { UsageError } from "../src/cli/lib/args.js";
import { verifyPrivateFile } from "../src/cli/lib/private-files.js";
import { digest } from "../src/cli/lib/review.js";

export type Choice = "A" | "B" | "tie" | "neither";
export type Outcome = "left" | "right" | "tie" | "neither";
/** `left` and `right` are the digests of the two videos. */
export interface Pair { id: string; brief: string; trial: number; left?: string; right?: string; missing?: "left" | "right" | "both" }
export interface RunRef { run: string; revision?: string; model?: string }
export interface Comparison { id: string; at: string; kind: "change" | "same"; left: RunRef; right: RunRef; pairs: Pair[] }
export interface Judgement { comparison: string; pair: string; pass: 1 | 2; choice: Choice; at: string }
export type StoredPick = Judgement & { outcome: Outcome };
export interface Tally {
  kind: Comparison["kind"];
  /** Every pair, failed runs included. */
  briefs: number;
  judged: number;
  left: number;
  right: number;
  ties: number;
  neither: number;
  unjudged: number;
  missingLeft: number;
  missingRight: number;
  luck: number;
  decision: "right is better" | "left is better" | "not proven" | "natural variation only";
}
/** What of a run's result the judging reads. */
export interface RunResult { brief: string; project: string; trial?: number; revision?: string; model?: string; render?: string; artifactDigest?: string }
/** `root` resolves a result's relative render path; renders must lie under `out`. */
export interface Dirs { root: string; out: string; results: string }

const CHOICES: readonly string[] = ["A", "B", "tie", "neither"];
const FFMPEG = process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg";

export function claudeArgs(prompt: string, allow: string[], deny: string[], model?: string): string[] {
  // Project settings and no MCP servers: a person's own settings and plugins must not tilt a measured run.
  const args = ["-p", prompt, "--output-format", "json", "--permission-mode", "acceptEdits", "--setting-sources", "project", "--strict-mcp-config",
    "--allowedTools", allow.join(" "), "--disallowedTools", deny.join(" ")];
  if (model) args.push("--model", model);
  return args;
}

/** One pair's outcome from its two passes: agreement stands, disagreement is a tie. */
export function outcomeOf(first: Outcome | undefined, second: Outcome | undefined): Outcome | undefined {
  if (first && second) return first === second ? first : "tie";
  return first ?? second;
}

/** One-sided sign test: the chance of `wins` or more out of wins + losses fair coin tosses. */
export function luck(wins: number, losses: number): number {
  const n = wins + losses;
  let ways = 1; // C(n, k), built up from C(n, 0)
  let sum = 0;
  for (let k = 0; k <= n; k++) {
    if (k >= wins) sum += ways;
    ways = (ways * (n - k)) / (k + 1);
  }
  return sum / 2 ** n;
}

/** A chance as a percentage with one decimal; one that exists is never printed as 0.0%. */
export const percent = (p: number) => (p > 0 && p < 0.0005 ? "<0.1%" : `${(p * 100).toFixed(1)}%`);

export function tally(c: Comparison, picks: { pair: string; pass: 1 | 2; outcome?: Outcome }[]): Tally {
  const count = { left: 0, right: 0, tie: 0, neither: 0 };
  let unjudged = 0;
  for (const p of c.pairs) {
    if (p.missing) continue;
    const [first, second] = [1, 2].map((pass) => picks.find((x) => x.pair === p.id && x.pass === pass)?.outcome);
    const outcome = outcomeOf(first, second);
    if (outcome) count[outcome]++;
    else unjudged++;
  }
  const { left, right, tie: ties, neither } = count;
  const judged = left + right + ties + neither;
  // At least as unlikely by luck as 8 wins to 2, however many pairs there are.
  const better = (wins: number, losses: number) => judged >= 10 && wins >= 8 && luck(wins, losses) <= luck(8, 2);
  return {
    kind: c.kind, briefs: c.pairs.length, judged, left, right, ties, neither, unjudged,
    missingLeft: c.pairs.filter((p) => p.missing === "left" || p.missing === "both").length,
    missingRight: c.pairs.filter((p) => p.missing === "right" || p.missing === "both").length,
    // Of the side that leads.
    luck: luck(Math.max(left, right), Math.min(left, right)),
    decision: c.kind === "same" ? "natural variation only" : better(right, left) ? "right is better" : better(left, right) ? "left is better" : "not proven",
  };
}

const describeRun = (r: RunRef) => `run ${r.run} (revision ${r.revision?.slice(0, 7) ?? "unknown"}, model ${r.model ?? "unknown"})`;

/** What may be shown: progress only, until the comparison is revealed. */
export function view(c: Comparison, t: Tally, revealed: boolean): { lines: string[]; data: Record<string, unknown> } {
  const progress = `${t.judged} of ${t.briefs} pairs judged`;
  if (!revealed) {
    const noVideo = c.pairs.filter((p) => p.missing).length;
    return {
      lines: [
        `${c.id} · ${progress}`,
        ...(noVideo ? [`${noVideo} without a video: counted, not judged`] : []),
        t.unjudged ? "tally --reveal is possible once every pair with both videos has a pick" : "tally --reveal closes the comparison and shows the result",
      ],
      data: { comparison: c.id, judged: t.judged, briefs: t.briefs, noVideo, complete: false },
    };
  }
  return {
    lines: [
      `${c.id} · ${progress}`,
      `left  = ${describeRun(c.left)}`,
      `right = ${describeRun(c.right)}`,
      `left ${t.left} · right ${t.right} · tie ${t.ties} · neither ${t.neither}`,
      ...(t.missingLeft ? [`missing video, left: ${t.missingLeft} (not a win for the other side)`] : []),
      ...(t.missingRight ? [`missing video, right: ${t.missingRight} (not a win for the other side)`] : []),
      `luck: ${percent(t.luck)} (chance that identical systems give one named side a lead this large)`,
      `decision: ${t.decision}`,
    ],
    data: { comparison: c.id, complete: true, leftRun: c.left.run, rightRun: c.right.run, tally: t },
  };
}

export function loadRun(dirs: Dirs, run: string): RunResult[] {
  const file = join(dirs.results, `${run}.json`);
  if (!/^[\w-]+$/.test(run ?? "") || run.startsWith("cmp-") || !existsSync(file)) throw new UsageError(`"${run ?? ""}" is not a run in ${dirs.results}`);
  const results = JSON.parse(readFileSync(file, "utf8")) as RunResult[];
  if (!Array.isArray(results) || results.some((r) => typeof r?.brief !== "string")) throw new UsageError(`${file} is not a run's results`);
  return results;
}

/** A run's revision and model are known only when every result agrees on them. */
export function refOf(run: string, results: RunResult[]): RunRef {
  const only = (key: "revision" | "model") => (results.every((r) => r[key] === results[0]?.[key]) ? results[0]?.[key] || undefined : undefined);
  return { run, revision: only("revision"), model: only("model") };
}

export const kindOf = (a: RunRef, b: RunRef): Comparison["kind"] =>
  a.revision && a.model && a.revision === b.revision && a.model === b.model ? "same" : "change";

/** Older results have no `trial`: it is the order of repeats of a brief. */
function withTrials(results: RunResult[]): (RunResult & { trial: number })[] {
  const seen = new Map<string, number>();
  return results.map((r) => {
    seen.set(r.brief, (seen.get(r.brief) ?? 0) + 1);
    return { ...r, trial: r.trial ?? seen.get(r.brief)! };
  });
}

/** The result's video, if it is there and still the one that was recorded. */
function video(dirs: Dirs, r: RunResult | undefined): { path: string; digest: string } | undefined {
  if (!r?.render?.endsWith(".mp4")) return;
  const path = resolve(dirs.root, r.render);
  if (!path.startsWith(resolve(dirs.out) + sep) || !existsSync(path)) return;
  const d = digest(path);
  if (r.artifactDigest && r.artifactDigest !== d) return;
  return { path, digest: d };
}

/** Puts one video into a pack. */
export type Packer = (src: string, dst: string) => void;

/** Streams unchanged, container metadata dropped: it could name the run. */
const strip: Packer = (src, dst) => {
  const r = spawnSync(FFMPEG, ["-v", "error", "-i", src, "-map", "0", "-c", "copy", "-map_metadata", "-1", "-map_chapters", "-1", "-fflags", "+bitexact", dst], { encoding: "utf8" });
  if (r.error) throw new Error(`cannot run ffmpeg (${r.error.message}): install it or set HYPERFRAMES_FFMPEG_PATH`);
  if (r.status !== 0) throw new Error(`ffmpeg could not pack ${src}: ${r.stderr}`);
};

const packDir = (dirs: Dirs, cmp: string) => join(dirs.out, "judge", cmp);
const passDir = (dirs: Dirs, cmp: string, pair: string, pass: number) => join(packDir(dirs, cmp), pair, `pass-${pass}`);
const keyFile = (dirs: Dirs, cmp: string, pair: string) => join(dirs.out, "judge-keys", cmp, `${pair}.json`);
/** One file per pair and pass, so that two picks at once cannot both be stored. */
const privatePicks = (dirs: Dirs, cmp: string) => join(dirs.out, "judge-keys", cmp, "picks");
/** Its existence closes the comparison. */
const publicPicks = (dirs: Dirs, cmp: string) => join(dirs.results, `${cmp}.picks.jsonl`);
const notesFile = (dirs: Dirs, cmp: string) => join(dirs.out, "judge-notes", `${cmp}.jsonl`);

interface Key { first: "left" | "right"; digests: Record<"1" | "2", { A: string; B: string }> }
type Slot = { brief: string; trial: number; left?: RunResult; right?: RunResult };

/** Pair two runs by brief and trial, or (without `b`) trials 1+2, 3+4 … of one run with itself. */
export function compare(dirs: Dirs, a: string, b?: string, pack: Packer = strip): { comparison: Comparison; packs: string; odd: string[] } {
  if (a === b) throw new UsageError(`a run against itself is not a change: use compare ${a} --self`);
  const ra = withTrials(loadRun(dirs, a));
  const slots: Slot[] = [];
  const odd: string[] = [];
  const left = refOf(a, ra);
  let right = left;
  let kind: Comparison["kind"] = "same";
  if (b === undefined) {
    for (const brief of new Set(ra.map((r) => r.brief))) {
      const trials = ra.filter((r) => r.brief === brief).sort((x, y) => x.trial - y.trial);
      for (let i = 0; i < trials.length; i += 2) {
        if (trials[i + 1]) slots.push({ brief, trial: trials[i].trial, left: trials[i], right: trials[i + 1] });
        else odd.push(`${brief} trial ${trials[i].trial}`);
      }
    }
  } else {
    const rb = withTrials(loadRun(dirs, b));
    right = refOf(b, rb);
    kind = kindOf(left, right);
    // A repeated trial queues up: no result may hide another.
    const rest = new Map<string, typeof rb>();
    const keyOf = (r: (typeof rb)[number]) => `${r.brief}\n${r.trial}`;
    for (const y of rb) rest.set(keyOf(y), [...(rest.get(keyOf(y)) ?? []), y]);
    for (const x of ra) slots.push({ brief: x.brief, trial: x.trial, left: x, right: rest.get(keyOf(x))?.shift() });
    // A trial only one side has still counts: the other side never produced it.
    for (const y of [...rest.values()].flat()) slots.push({ brief: y.brief, trial: y.trial, right: y });
  }
  if (!slots.length) throw new Error("nothing to pair");

  const at = new Date().toISOString();
  const id = `cmp-${at.replace(/\D/g, "")}`;
  mkdirSync(join(dirs.out, "judge-keys", id), { recursive: true });
  const packPair = (slot: Slot, i: number): Pair => {
    const pairId = `p${i + 1}`;
    const videos = { left: video(dirs, slot.left), right: video(dirs, slot.right) };
    const pair: Pair = { id: pairId, brief: slot.brief, trial: slot.trial, left: videos.left?.digest, right: videos.right?.digest };
    if (!videos.left || !videos.right) return { ...pair, missing: videos.left ? "right" : videos.right ? "left" : "both" };
    const first = randomInt(2) ? "left" : "right";
    const second = first === "left" ? "right" : "left";
    const digests = {} as Key["digests"];
    for (const [pass, A, B] of [[1, first, second], [2, second, first]] as const) {
      const dir = passDir(dirs, id, pairId, pass);
      mkdirSync(dir, { recursive: true });
      pack(videos[A]!.path, join(dir, "A.mp4"));
      pack(videos[B]!.path, join(dir, "B.mp4"));
      digests[pass] = { A: digest(join(dir, "A.mp4")), B: digest(join(dir, "B.mp4")) };
    }
    writeFileSync(keyFile(dirs, id, pairId), JSON.stringify({ first, digests } satisfies Key));
    return pair;
  };
  let pairs: Pair[];
  try {
    pairs = slots.map(packPair);
  } catch (e) {
    // Nothing is published yet: drop the partial packs and keys too.
    for (const dir of [packDir(dirs, id), join(dirs.out, "judge-keys", id)]) rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  const comparison: Comparison = { id, at, kind, left, right, pairs };
  mkdirSync(dirs.results, { recursive: true });
  writeFileSync(join(dirs.results, `${id}.json`), JSON.stringify(comparison, null, 2) + "\n");
  return { comparison, packs: packDir(dirs, id), odd };
}

function loadComparison(dirs: Dirs, id: string): Comparison {
  const file = join(dirs.results, `${id}.json`);
  if (!/^cmp-\d+$/.test(id ?? "") || !existsSync(file)) throw new UsageError(`"${id ?? ""}" is not a comparison in ${dirs.results}`);
  const c = JSON.parse(readFileSync(file, "utf8")) as Comparison;
  if (c?.id !== id || !Array.isArray(c.pairs) || c.pairs.some((p, i) => p?.id !== `p${i + 1}`))
    throw new UsageError("Invalid comparison or pair ids");
  return c;
}

function parsePick(text: string, file: string): StoredPick {
  let p: Partial<StoredPick> | null = null;
  try {
    p = JSON.parse(text) as Partial<StoredPick> | null;
  } catch {
    /* reported below */
  }
  if (typeof p?.pair !== "string" || (p.pass !== 1 && p.pass !== 2) || !["left", "right", "tie", "neither"].includes(p.outcome!)) {
    throw new Error(`${file} is not a stored pick`);
  }
  return p as StoredPick;
}

const publishedPicks = (file: string) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => parsePick(line, file));

function pendingPicks(dir: string): StoredPick[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((name) => parsePick(readFileSync(join(dir, name), "utf8"), join(dir, name)));
}

function checkedPack(dirs: Dirs, cmp: string, p: Pair, pass: 1 | 2) {
  if (!/^p[1-9]\d*$/.test(p.id)) throw new UsageError("Invalid pair id");
  const dir = passDir(dirs, cmp, p.id, pass);
  const files = { A: join(dir, "A.mp4"), B: join(dir, "B.mp4") };
  if (p.missing || !existsSync(keyFile(dirs, cmp, p.id)) || !existsSync(files.A) || !existsSync(files.B)) {
    throw new Error(`no pack for ${p.id} pass ${pass}`);
  }
  const key = JSON.parse(readFileSync(keyFile(dirs, cmp, p.id), "utf8")) as Key;
  if (key?.first !== "left" && key?.first !== "right") throw new Error("Invalid screening key");
  for (const letter of ["A", "B"] as const) {
    if (digest(files[letter]) !== key.digests[pass][letter]) throw new Error(`${files[letter]} has changed since it was packed: nothing recorded`);
  }
  return { files, key };
}

/** Give the screening page just the checked letters for one pass. Keep the key and results private. */
export function screening(dirs: Dirs, cmp: string, pass: number) {
  if (pass !== 1 && pass !== 2) throw new UsageError("--pass is 1 or 2");
  const c = loadComparison(dirs, cmp);
  if (existsSync(publicPicks(dirs, cmp))) throw new Error("this comparison is closed");
  const pairs = c.pairs.filter(p => !p.missing).map(p => ({
    id: p.id, ...checkedPack(dirs, cmp, p, pass).files,
  }));
  if (!pairs.length) throw new UsageError("no complete pairs to screen");
  return pairs;
}

/** A private snapshot for the confirmation prompt. Never send these digests to the viewer. */
export function screeningStatus(dirs: Dirs, cmp: string, pass: 1 | 2) {
  const pairs = screening(dirs, cmp, pass);
  return {
    comparison: digest(join(dirs.results, `${cmp}.json`)),
    pairs: pairs.map(({ id }) => ({
      id,
      key: digest(keyFile(dirs, cmp, id)),
      recorded: existsSync(join(privatePicks(dirs, cmp), `${id}-${pass}.json`)),
    })),
  };
}

function privateTarget(dirs: Dirs, file: string) {
  const root = resolve(dirs.out);
  for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (info && !info.isDirectory()) throw new Error("Private judging needs an unlinked directory");
    if (dir === root) break;
    if (dirname(dir) === dir) throw new Error("Private judging needs a path inside the output directory");
  }
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const old = lstatSync(file, { throwIfNoEntry: false });
  if (old && (!old.isFile() || old.nlink !== 1)) throw new Error("Private judging needs regular files without other links");
  verifyPrivateFile(file);
}

/** Store one pick. It is final, and nothing about the answer comes back. */
export function judge(dirs: Dirs, cmp: string, pair: string, pass: number, pick: string, note?: string, recall?: string): { notes?: string } {
  const c = loadComparison(dirs, cmp);
  const p = c.pairs.find((x) => x.id === pair);
  if (!p) throw new UsageError(`unknown pair "${pair ?? ""}" in ${cmp}: ${c.pairs.map((x) => x.id).join(", ")}`);
  if (pass !== 1 && pass !== 2) throw new UsageError("--pass is 1 or 2");
  if (!CHOICES.includes(pick)) throw new UsageError(`--pick is one of ${CHOICES.join(", ")}`);
  const choice = pick as Choice;
  if (existsSync(publicPicks(dirs, cmp))) throw new Error("this comparison is closed");
  const { key } = checkedPack(dirs, cmp, p, pass);
  const aSide = pass === 1 ? key.first : key.first === "left" ? "right" : "left";
  const outcome: Outcome = choice === "A" ? aSide : choice === "B" ? (aSide === "left" ? "right" : "left") : choice;
  const at = new Date().toISOString();
  const file = join(privatePicks(dirs, cmp), `${p.id}-${pass}.json`);
  privateTarget(dirs, file);
  const notes = note || recall !== undefined ? notesFile(dirs, cmp) : undefined;
  if (notes) privateTarget(dirs, notes);
  try {
    const stored: StoredPick = { comparison: cmp, pair: p.id, pass, choice, outcome, at };
    writeFileSync(file, JSON.stringify(stored) + "\n", { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    throw new Error(`${p.id} pass ${pass} already has a pick, and a pick is final`);
  }
  if (!notes) return {};
  // Outside the pack, which gets shared, and outside results: the repository is public.
  const line = JSON.stringify({ pair: p.id, pass, note, recall, at }).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
  try {
    appendFileSync(notes, line + "\n", { mode: 0o600 });
  } catch {
    throw new Error("Pick recorded. The private notes could not be saved. Keep the original words separately.");
  }
  return { notes };
}

/** Progress, or with `reveal` the one step that publishes the picks and closes the comparison. */
export function tallyComparison(dirs: Dirs, cmp: string, reveal = false) {
  const c = loadComparison(dirs, cmp);
  const published = publicPicks(dirs, cmp);
  // Once closed, the published file is the whole record: no out/ is needed, and nothing is rewritten.
  if (existsSync(published)) return view(c, tally(c, publishedPicks(published)), true);
  const picks = pendingPicks(privatePicks(dirs, cmp));
  const t = tally(c, picks);
  if (!reveal) return view(c, t, false);
  if (t.unjudged) throw new Error(`cannot reveal ${cmp}: ${t.unjudged} ${t.unjudged === 1 ? "pair" : "pairs"} still without a pick`);
  writeFileSync(published, picks.map((p) => JSON.stringify(p) + "\n").join(""), { flag: "wx" });
  return view(c, t, true);
}

/** Two runs of one revision count as a change when either model is unknown: say so. */
export const unrecognisedSame = (c: Comparison) =>
  c.kind === "change" && !!c.left.revision && c.left.revision === c.right.revision && !(c.left.model && c.right.model);
