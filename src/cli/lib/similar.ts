/**
 * How alike two films are in structure: how they open, their pacing, their joins, their moves and
 * where things sit. Copy, colour, theme, assets and sound take no part. It advises; it is not a
 * quality score, and its weights are not calibrated against a person's eye.
 */
import type { BuildResult } from "../../build/build.js";
import { PROPS, type SceneTimeline, type Tween } from "../../motion/types.js";

export interface Fingerprint {
  /** The first scene, as a sorted set: `role:…`, `move:…`, `camera:…`, `register:…`, `ui`, `join:…`. */
  opening: string[];
  /** Each scene's hold in seconds, in order: from its start to the next one's, the last to the end. */
  structure: number[];
  /** The join after each scene but the last; `cut` for none. */
  joins: string[];
  /** Each preset's (or raw tween's main prop's) share of the scenes' own tweens: not the camera's or a join's. */
  moves: Record<string, number>;
  /** Per scene, the grid cells its anchored, non-decor elements cover. */
  framing: string[][];
}

export interface Likeness {
  overall: number;
  opening: number;
  structure: number;
  /** Null when neither film has a join. */
  joins: number | null;
  moves: number;
  framing: number | null;
}

const WEIGHTS = { opening: 0.25, structure: 0.15, joins: 0.15, moves: 0.25, framing: 0.2 } as const;
const COLUMNS = "ABCDEF";

const isCamera = (t: Tween) => t.kind === "camera" || t.target.endsWith(".camera");

/** What the camera does in a scene: the first zoom says push or pull; travel alone is a pan; turning or moving in depth, a move. */
function cameraMove(sc: SceneTimeline): string {
  /** Where the camera was last left, by property. */
  const last = new Map<string, number>();
  let pans = false;
  let moves = false;
  for (const t of sc.tweens.filter(isCamera).sort((a, b) => a.start - b.start)) {
    if (t.measure?.kind === "focus") return "push";
    for (const p of ["scale", "x", "y", "z", "rotate", "rotateX", "rotateY"] as const) {
      const range = t.props[p];
      if (!range) continue;
      const from = range[0] ?? last.get(p) ?? (p === "scale" ? 1 : 0);
      last.set(p, range[1]);
      if (range[1] === from) continue;
      if (p === "scale") return range[1] > from ? "push" : "pull";
      if (p === "x" || p === "y") pans = true;
      else moves = true;
    }
  }
  return pans ? "pan" : moves ? "move" : "still";
}

/** The grid cells of an anchor: "B2" or "B2:C3". */
function cells(anchor: string): string[] {
  const [a, b = a] = anchor.split(":");
  const span = (x: number, y: number) => Array.from({ length: Math.abs(y - x) + 1 }, (_, i) => Math.min(x, y) + i);
  return span(COLUMNS.indexOf(a[0]), COLUMNS.indexOf(b[0])).flatMap((c) => span(Number(a[1]), Number(b[1])).map((r) => `${COLUMNS[c]}${r}`));
}

export function fingerprint(b: BuildResult): Fingerprint {
  const sb = b.storyboard!;
  const timeline = b.timeline!;
  const scenes = sb.scenes;
  const joins = scenes.slice(0, -1).map((s) => s.transition?.type ?? "cut");

  const [first] = scenes;
  const [opens] = timeline.scenes;
  const inFirst = b.elements.filter((e) => e.scene === first.id);
  const roles = first.elements.flatMap((e) => (e.role ? [`role:${e.role}`] : []));
  const opening = new Set([
    ...roles,
    ...opens.tweens.flatMap((t) => (t.preset ? [`move:${t.preset}`] : [])),
    `camera:${cameraMove(opens)}`,
    `register:${first.register ?? sb.register ?? "calm"}`,
    ...(inFirst.some((e) => e.ui) ? ["ui"] : []),
    ...(joins.length ? [`join:${joins[0]}`] : []),
  ]);

  const structure = timeline.scenes.map((s, i) => (timeline.scenes[i + 1]?.start ?? timeline.duration) - s.start);

  const counts = new Map<string, number>();
  let total = 0;
  for (const t of timeline.scenes.flatMap((s) => s.tweens)) {
    // A join's tweens are counted in `joins`.
    if (isCamera(t) || t.kind === "transition") continue;
    // A raw tween is named for what it changes; opacity only when it changes nothing else.
    const key = t.preset ?? `prop:${PROPS.find((p) => p !== "opacity" && t.props[p]) ?? "opacity"}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    total++;
  }
  const moves = Object.fromEntries([...counts].map(([k, n]) => [k, n / total]));

  const framing = scenes.map((s) => [...new Set(s.elements.flatMap((e) => (e.anchor && e.role && e.role !== "decor" ? cells(e.anchor) : [])))].sort());

  return { opening: [...opening].sort(), structure, joins, moves, framing };
}

/** Shared over all; two empty sets are the same set. */
function jaccard(a: string[], b: string[]): number {
  const all = new Set([...a, ...b]);
  return all.size ? (new Set(a).size + new Set(b).size - all.size) / all.size : 1;
}

function editDistance(a: string[], b: string[]): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** One hold over the other, the shorter over the longer; two of nothing are the same. */
const ratio = (a: number, b: number) => (Math.max(a, b) > 0 ? Math.min(a, b) / Math.max(a, b) : 1);

/** The nearest of `from`'s items for place `i` of `length`. */
const resample = <T>(from: T[], i: number, length: number): T => from[Math.floor(((i + 0.5) * from.length) / length)];

const mean = (values: number[]) => values.reduce((s, v) => s + v, 0) / values.length;

export function likeness(a: Fingerprint, b: Fingerprint): Likeness {
  const longest = Math.max(a.joins.length, b.joins.length);
  const keys = [...new Set([...Object.keys(a.moves), ...Object.keys(b.moves)])].sort();
  const scenes = Math.max(a.structure.length, b.structure.length);
  /** The longer film's places, each with the two films' nearest scenes. */
  const pairs = <T>(x: T[], y: T[]) => Array.from({ length: scenes }, (_, i) => [resample(x, i, scenes), resample(y, i, scenes)] as const);
  const anchored = (f: Fingerprint) => f.framing.some((s) => s.length);
  // A place where neither film says where anything sits says nothing about their framing.
  const framed = anchored(a) && anchored(b) ? pairs(a.framing, b.framing).filter(([p, q]) => p.length || q.length) : [];

  const parts = {
    opening: jaccard(a.opening, b.opening),
    structure: mean(pairs(a.structure, b.structure).map(([p, q]) => ratio(p, q))) * ratio(a.structure.length, b.structure.length),
    joins: longest ? 1 - editDistance(a.joins, b.joins) / longest : null,
    // Two films with no moves at all are alike in that.
    moves: keys.length ? keys.reduce((s, k) => s + Math.min(a.moves[k] ?? 0, b.moves[k] ?? 0), 0) : 1,
    framing: framed.length ? mean(framed.map(([p, q]) => jaccard(p, q))) : null,
  };

  // The other parts carry the weight of one that says nothing.
  let sum = 0;
  let weight = 0;
  for (const [part, w] of Object.entries(WEIGHTS)) {
    const v = parts[part as keyof typeof WEIGHTS];
    if (v === null) continue;
    sum += w * v;
    weight += w;
  }
  return { overall: sum / weight, ...parts };
}

const SHARED = [
  ["opening", "opens in a similar way"],
  ["structure", "similar pacing"],
  ["joins", "similar joins"],
  ["moves", "similar moves"],
  ["framing", "similar framing"],
] as const;

/** The parts two films share, in words. */
export const shared = (l: Likeness): string => SHARED.filter(([part]) => (l[part] ?? 0) >= 0.7).map(([, words]) => words).join("; ") || "no part stands out";

export const describe = (other: string, l: Likeness): string => `${other}: ${shared(l)}`;
