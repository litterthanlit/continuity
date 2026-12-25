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
  /** The scene boundaries as shares of the film, read at 12 equal steps through the scenes. */
  structure: number[];
  /** The join after each scene but the last; `cut` for none. */
  joins: string[];
  /** Each preset's (or raw tween's main prop's) share of the non-camera tweens. */
  moves: Record<string, number>;
  /** Per scene, the grid cells its anchored, non-decor elements cover. */
  framing: string[][];
}

export interface Likeness {
  overall: number;
  opening: number;
  structure: number;
  joins: number;
  moves: number;
  framing: number | null;
}

const WEIGHTS = { opening: 0.25, structure: 0.15, joins: 0.15, moves: 0.25, framing: 0.2 } as const;
const STEPS = 12;
const COLUMNS = "ABCDEF";

const isCamera = (t: Tween) => t.kind === "camera" || t.target.endsWith(".camera");

/** What the camera does in a scene: the first zoom says push or pull; travel alone is a pan. */
function cameraMove(sc: SceneTimeline): string {
  const scale = new Map<string, number>();
  let pans = false;
  for (const t of sc.tweens.filter(isCamera).sort((a, b) => a.start - b.start)) {
    if (t.measure?.kind === "focus") return "push";
    for (const p of ["scale", "x", "y"] as const) {
      const range = t.props[p];
      if (!range) continue;
      const from = range[0] ?? scale.get(p) ?? (p === "scale" ? 1 : 0);
      scale.set(p, range[1]);
      if (range[1] === from) continue;
      if (p === "scale") return range[1] > from ? "push" : "pull";
      pans = true;
    }
  }
  return pans ? "pan" : "still";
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
  const roles = (first.elements.length ? first.elements : inFirst).flatMap((e) => (e.role ? [`role:${e.role}`] : []));
  const opening = new Set([
    ...roles,
    ...opens.tweens.flatMap((t) => (t.preset ? [`move:${t.preset}`] : [])),
    `camera:${cameraMove(opens)}`,
    `register:${first.register ?? sb.register ?? "calm"}`,
    ...(inFirst.some((e) => e.ui) ? ["ui"] : []),
    ...(joins.length ? [`join:${joins[0]}`] : []),
  ]);

  // Scene i runs from its start to the next one's; the last to the end. So the shares sum to 1.
  const ends = timeline.scenes.map((_, i) => (timeline.scenes[i + 1]?.start ?? timeline.duration) / timeline.duration);
  const boundaries = [0, ...ends];
  const structure = Array.from({ length: STEPS }, (_, k) => {
    const x = ((k + 0.5) / STEPS) * ends.length;
    const i = Math.floor(x);
    return boundaries[i] + (boundaries[i + 1] - boundaries[i]) * (x - i);
  });

  const counts = new Map<string, number>();
  let total = 0;
  for (const t of timeline.scenes.flatMap((s) => s.tweens)) {
    if (isCamera(t)) continue;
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

/** The nearest of `from`'s items for place `i` of `length`. */
const resample = <T>(from: T[], i: number, length: number): T => from[Math.floor(((i + 0.5) * from.length) / length)];

export function likeness(a: Fingerprint, b: Fingerprint): Likeness {
  const counts = [a.joins.length + 1, b.joins.length + 1];
  const apart = a.structure.reduce((s, v, i) => s + Math.abs(v - b.structure[i]), 0) / STEPS;
  const longest = Math.max(a.joins.length, b.joins.length);
  const keys = [...new Set([...Object.keys(a.moves), ...Object.keys(b.moves)])].sort();
  const anchored = (f: Fingerprint) => f.framing.some((s) => s.length);
  const scenes = Math.max(a.framing.length, b.framing.length);

  const parts = {
    opening: jaccard(a.opening, b.opening),
    structure: (1 - Math.min(1, 4 * apart) + Math.min(...counts) / Math.max(...counts)) / 2,
    joins: longest ? 1 - editDistance(a.joins, b.joins) / longest : 1,
    // Two films with no moves at all are alike in that.
    moves: keys.length ? keys.reduce((s, k) => s + Math.min(a.moves[k] ?? 0, b.moves[k] ?? 0), 0) : 1,
    framing:
      anchored(a) && anchored(b)
        ? Array.from({ length: scenes }, (_, i) => jaccard(resample(a.framing, i, scenes), resample(b.framing, i, scenes))).reduce((s, v) => s + v, 0) / scenes
        : null,
  };

  // Without framing the other parts carry its weight.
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
  ["opening", "opens the same way"],
  ["structure", "same pacing"],
  ["joins", "same joins"],
  ["moves", "similar moves"],
  ["framing", "similar framing"],
] as const;

/** The parts two films share, in words. */
export const shared = (l: Likeness): string => SHARED.filter(([part]) => (l[part] ?? 0) >= 0.7).map(([, words]) => words).join("; ") || "little in common";

export const describe = (other: string, l: Likeness): string => `${other}: ${shared(l)}`;
