import { musicAt, nearest, onFrame, type SceneMusic } from "../audio/grid.js";
import { orbitPose, type Orbit, type Trajectory } from "./trajectory.js";
import { naturalDuration } from "./easing.js";
import {
  allPresets,
  type EmphasisPreset,
  type EnterPreset,
  type ExitPreset,
  type PresetName,
  type PresetOptions,
} from "./presets.js";
import {
  EXIT_FACTOR,
  durations,
  eases,
  fitEase,
  CELL_RADIUS,
  dotScale,
  readTime,
  resolveDuration,
  resolveEase,
  resolveStagger,
  SETTLED_HOLD,
  staggers,
  type DurationToken,
  type EaseToken,
  type StaggerToken,
  visualOf,
} from "./tokens.js";
import type {
  CounterFormat,
  EaseSpec,
  Loop,
  PropName,
  PropRange,
  SplitMode,
  StaggerFrom,
  Tween,
  TweenKind,
} from "./types.js";

/**
 * When something happens, scene-local:
 * - `1.2` seconds
 * - `"b2"` a storyboard beat, `"b2+0.15"` / `"b2-0.1"` offsets from it
 * - `"end"` / `"end-0.6"` relative to the scene end
 * - `"after:headline"` / `"after:headline+0.1"` when the last tween on that element ends
 * - with music: `"beat:4"` the scene's 5th beat (0 = its first; `"beat:2.5"` between beats),
 *   `"bar:1"` its second bar, `"hit:0"` its first strong hit — offsets work: `"beat:4-0.05"`
 */
export type At = number | string;

/** Grid a start time snaps to (nearest point in the scene): beats, half beats, bars or hits. */
export type Snap = "beat" | "half" | "bar" | "hit";

export type StaggerSpec = StaggerToken | number | { each: number | StaggerToken; from?: StaggerFrom };

export interface TimingOptions {
  at?: At;
  duration?: number | DurationToken;
  ease?: EaseToken | EaseSpec;
  /** Lint rule ids this motion deliberately breaks (document why in a comment). */
  allow?: string[];
  /** Squash and stretch along the element's own motion, 0..0.5 (energetic register: objects with mass). */
  squash?: number;
  /** Move the start to the nearest beat, half beat, bar or hit of the music. */
  snap?: Snap;
}

export interface PresetCallOptions extends TimingOptions, PresetOptions {
  /** Animate the target's characters, words or lines instead of the whole element. */
  split?: SplitMode;
  /** Gap between split parts, or between targets when several are passed. */
  stagger?: StaggerSpec;
  /** Force/disable the overflow mask around split parts. */
  mask?: boolean;
}

export interface TweenCallOptions extends TimingOptions {
  kind?: TweenKind;
  split?: SplitMode;
  stagger?: StaggerSpec;
  mask?: boolean;
}

export interface GroupOptions extends TimingOptions {
  /** Default zero, so geometric formations move together. */
  stagger?: StaggerSpec;
}

export interface OrbitOptions extends GroupOptions {
  /** Radius in px, or separate horizontal and vertical radii. */
  radius: number | [number, number];
  /** Offset from the members' shared layout origin, in px. */
  center?: [number, number];
  /** Clockwise degrees from three o'clock, then degrees travelled. */
  phase?: number;
  sweep?: number;
  /** Degrees between members. Defaults to even spacing around the orbit. */
  spacing?: number;
  /** Fractional change in size at the front/back, 0 to less than 1. */
  depth?: number;
  /** Optional middle z-index. Members move up to 100 layers either side. */
  stack?: number;
}

export interface FormationMember {
  target: string;
  /** End offsets from layout in px. Starts at the preceding move's endpoint. */
  x: number;
  y: number;
  /** Offset of the midpoint from the straight path, in px. */
  bend?: [number, number];
  scale?: number;
  layer?: number;
}

export interface LoopOptions {
  period: number;
  phase?: number;
  at?: At;
  until?: At;
}

export interface CounterOptions extends TimingOptions, Partial<CounterFormat> {
  from?: number;
  to: number;
}

const DEFAULT_SPLIT_STAGGER: Record<SplitMode, StaggerToken> = {
  chars: "char",
  words: "word",
  lines: "line",
};

export class MotionError extends Error {}

/** m.retype: the pause between a cleared phrase and the next one's first key. */
const RETYPE_GAP = 0.1;
/** m.grid "grow": a cell's size as a dot, and how long it stays one before it swells into its square. */
const GROW_DOT = 0.3;
const GROW_LEAD = 0.2;
/** m.cycle: how far (% of its own height) a word travels to clear the slot's clip. */
const CYCLE_TRAVEL = 120;

export class MotionBuilder {
  readonly tweens: Tween[] = [];
  readonly loops: Loop[] = [];
  private calls = 0;

  constructor(
    readonly scene: string,
    readonly duration: number,
    readonly beats: Record<string, number>,
    /** Part counts estimated from the rendered view (so `after:` knows when a split cascade ends). */
    private readonly partsOf?: (target: string, mode: SplitMode) => number | undefined,
    /** Settled font channel values and ranges of a target, from its type kit (axis presets start from them). */
    private readonly basesOf?: (target: string) => { values: Partial<Record<PropName, number>>; ranges: Partial<Record<PropName, [number, number]>> } | undefined,
    /** Frame size in px (camera origins). */
    private readonly frame: { width: number; height: number } = { width: 1920, height: 1080 },
    /** The music on this scene's clock, when the storyboard has a soundtrack: `m.music.beats` etc. */
    readonly music?: SceneMusic,
    /** A rendered element's `data-ct-*` attributes (without the prefix): what a kit component says about its own parts. */
    private readonly dataOf?: (target: string) => Record<string, string> | undefined,
  ) {}

  /** Full `data-ct` id for a scene element. */
  id(el: string): string {
    if (el.includes(".")) return el;
    return `${this.scene}.${el}`;
  }

  /** Resolve an `At` to scene-local seconds. */
  time(at: At | undefined, fallback = 0): number {
    if (at === undefined) return fallback;
    if (typeof at === "number") return at;
    // The whole string first: an id may end in "-2" (card-2, drop-2), which is not "minus 2 seconds".
    const whole = this.refTime(at.trim());
    if (whole !== undefined) return round(whole);
    const m = /^\s*([A-Za-z_][\w:.-]*?)\s*(?:([+-])\s*(\d*\.?\d+))?\s*$/.exec(at);
    if (!m) throw new MotionError(`[${this.scene}] Can't parse time "${at}". Use seconds, "b1", "b1+0.2", "end-0.5", "after:el" or "beat:4".`);
    const [, ref, sign, num] = m;
    const offset = num ? (sign === "-" ? -1 : 1) * Number(num) : 0;
    const base = this.refTime(ref);
    if (base !== undefined) return round(base + offset);
    // endOf explains an "after:" with nothing to follow.
    if (ref.startsWith("after:")) return round(this.endOf(ref.slice(6)) + offset);
    throw new MotionError(`[${this.scene}] Unknown beat "${ref}". Beats in this scene: ${Object.keys(this.beats).join(", ") || "(none)"}`);
  }

  /** The scene time a reference names (a beat, "start", "end", "after:el", "beat:4"), or undefined when it names nothing here. */
  private refTime(ref: string): number | undefined {
    if (ref === "end") return this.duration;
    if (ref === "start") return 0;
    const onMusic = /^(beat|bar|hit):(\d*\.?\d+)$/.exec(ref);
    if (onMusic) return this.onMusic(onMusic[1] as "beat" | "bar" | "hit", Number(onMusic[2]));
    if (ref.startsWith("after:")) {
      const id = this.id(ref.slice(6));
      return this.tweens.some((t) => t.target === id) ? this.endOf(ref.slice(6)) : undefined;
    }
    return ref in this.beats ? this.beats[ref] : undefined;
  }

  /** Scene time of the scene's Nth beat, bar or hit (0 = the first at or after its start). */
  private onMusic(kind: "beat" | "bar" | "hit", n: number): number {
    const m = this.music;
    if (!m) throw new MotionError(`[${this.scene}] "${kind}:${n}" needs music — add "music" to the storyboard.`);
    if (kind === "hit" && !Number.isInteger(n)) throw new MotionError(`[${this.scene}] hits are counted in whole numbers ("hit:${Math.floor(n)}").`);
    if (kind !== "hit" && !(m.bpm > 0)) throw new MotionError(`[${this.scene}] "${kind}:${n}" — no tempo could be found in the track. Set "bpm" on "music" in the storyboard.`);
    const t = musicAt(m, kind === "beat" ? { beat: n } : kind === "bar" ? { bar: n } : { hit: n }, 0, 60 / m.bpm);
    if (t === undefined) throw new MotionError(`[${this.scene}] there is no hit ${n} in this scene (it has ${m.hits.length}).`);
    // On the video's frames, as the storyboard's beats are: rounding on the scene's clock could
    // land a frame away from them.
    return round(Math.max(0, onFrame(m.start + t, m.fps) - m.start));
  }

  /** A start time: `at`, moved to the nearest point of the music when `snap` asks. */
  private startOf(opts: { at?: At; snap?: Snap }): number {
    const t = this.time(opts.at);
    if (!opts.snap) return t;
    const m = this.music;
    if (!m) throw new MotionError(`[${this.scene}] snap: "${opts.snap}" needs music — add "music" to the storyboard.`);
    const points =
      opts.snap === "bar" ? m.bars : opts.snap === "hit" ? m.hits.map((h) => h.t) : opts.snap === "half" ? m.beats.flatMap((b, i) => (i + 1 < m.beats.length ? [b, (b + m.beats[i + 1]) / 2] : [b])) : m.beats;
    const p = nearest(points.filter((x) => x >= 0 && x <= this.duration), t);
    return p === undefined ? t : round(Math.max(0, onFrame(m.start + p, m.fps) - m.start));
  }

  /** End time of the last tween declared so far on an element. */
  endOf(el: string): number {
    const id = this.id(el);
    let end = -1;
    for (const t of this.tweens) {
      if (t.target === id) end = Math.max(end, t.start + t.duration + this.splitSpan(t));
    }
    if (end < 0) throw new MotionError(`[${this.scene}] "after:${el}" — no motion declared on "${el}" yet.`);
    return round(end);
  }

  enter(targets: string | string[], preset: EnterPreset, opts: PresetCallOptions = {}): this {
    return this.preset(targets, preset, opts);
  }

  exit(targets: string | string[], preset: ExitPreset, opts: PresetCallOptions = {}): this {
    return this.preset(targets, preset, opts);
  }

  emphasize(targets: string | string[], preset: EmphasisPreset, opts: PresetCallOptions = {}): this {
    return this.preset(targets, preset, opts);
  }

  /** Free-form tween. Prefer presets; use this for bespoke moves (with token eases/durations). */
  tween(targets: string | string[], props: Partial<Record<PropName, PropRange | number>>, opts: TweenCallOptions = {}): this {
    const list = toList(targets);
    const { spec: token, name } = resolveEase(opts.ease ?? "responsive");
    const duration = opts.duration !== undefined ? resolveDuration(opts.duration) : (naturalDuration(token) ?? durations.responsive);
    const spec = fitEase(token, name, duration);
    const start = this.startOf(opts);
    const normalized = normalizeProps(props);
    const offsets = this.targetOffsets(list.length, opts);
    const group = list.length > 1 ? `${this.scene}#${++this.calls}` : undefined;
    list.forEach((el, i) => {
      this.push({
        target: this.id(el),
        group,
        kind: opts.kind ?? "move",
        start: round(start + offsets[i]),
        duration,
        ease: spec,
        easeName: name,
        props: normalized,
        ...this.splitFields(opts.split, opts.stagger, opts.mask),
        allow: opts.allow,
        squash: opts.squash,
      });
    });
    return this;
  }

  /**
   * Move the scene camera (a wrapper around the whole scene). Defaults to a slow push over the
   * rest of the scene. The camera scales about the frame centre; `origin` (px in the frame, e.g.
   * the left edge of a left-aligned statement) holds that point still instead, by adding the
   * translation (centre − origin) × (scale − 1) — so litt's push never drifts left-aligned type.
   */
  camera(props: Partial<Record<PropName, PropRange | number>>, opts: TimingOptions & { origin?: { x: number; y: number } } = {}): this {
    const start = this.startOf(opts);
    const { spec: token, name } = resolveEase(opts.ease ?? "inOut");
    const duration = opts.duration !== undefined ? resolveDuration(opts.duration) : round(this.duration - start);
    const spec = fitEase(token, name, duration);
    if (opts.origin && props.scale !== undefined) {
      const [s0, s1] = typeof props.scale === "number" ? [1, props.scale] : [props.scale[0] ?? 1, props.scale[1]];
      const shift = (axis: "x" | "y", centre: number, anchor: number) => {
        const user = props[axis];
        const [u0, u1] = user === undefined ? [0, 0] : typeof user === "number" ? [0, user] : [user[0] ?? 0, user[1]];
        props = { ...props, [axis]: [round(u0 + (centre - anchor) * (s0 - 1)), round(u1 + (centre - anchor) * (s1 - 1))] };
      };
      shift("x", this.frame.width / 2, opts.origin.x);
      shift("y", this.frame.height / 2, opts.origin.y);
    }
    this.push({
      target: `${this.scene}.camera`,
      kind: "camera",
      start,
      duration,
      ease: spec,
      easeName: name,
      props: normalizeProps(props),
      allow: opts.allow,
    });
    return this;
  }

  /**
   * Continuous sine motion added on top of other motion. litt: motion that is
   * not a response never performs, so the lint warns on loops (`ambient-loop`)
   * — the camera's slow push is the ambient life. A caret blink is the exception.
   */
  loop(target: string, amplitudes: Partial<Record<PropName, number>>, opts: LoopOptions & { blink?: boolean }): this {
    const start = this.time(opts.at);
    const end = opts.until !== undefined ? this.time(opts.until) : null;
    for (const [prop, amplitude] of Object.entries(amplitudes) as [PropName, number][]) {
      this.loops.push({ target: this.id(target), prop, amplitude, period: opts.period, phase: opts.phase ?? 0, start, end, ...(opts.blink ? { blink: true } : {}) });
    }
    return this;
  }

  /** Sweep upright elements around a circle or ellipse. One timeline move per member. */
  orbit(targets: string | string[], opts: OrbitOptions): this {
    const list = toList(targets);
    const radius: [number, number] = typeof opts.radius === "number" ? [opts.radius, opts.radius] : opts.radius;
    const { center = [0, 0], depth, stack, phase = 0, sweep = 360, spacing = 360 / list.length } = opts;
    if (!pair(center) || !pair(radius) || radius.some(r => r <= 0) ||
        ![phase, sweep, spacing].every(Number.isFinite) ||
        (depth !== undefined && !(Number.isFinite(depth) && depth >= 0 && depth < 1)) ||
        (stack !== undefined && !Number.isSafeInteger(stack)))
      throw new MotionError("orbit needs positive radii, finite geometry, depth in [0, 1) and an integer stack.");
    return this.choreograph(list, opts, (i) => {
      const trajectory: Orbit = { kind: "orbit", radius: [...radius], center: [...center], phase: phase + spacing * i, sweep, depth, stack };
      const a = orbitPose(trajectory, 0), b = orbitPose(trajectory, 1);
      if (![...Object.values(a), ...Object.values(b)].every(Number.isFinite))
        throw new MotionError("Orbit geometry exceeds the numeric range.");
      const props: Tween["props"] = { x: [a.x, b.x], y: [a.y, b.y] };
      if (depth !== undefined) props.scale = [a.scale!, b.scale!];
      if (stack !== undefined) props.layer = [a.layer!, b.layer!];
      return { trajectory, props };
    });
  }

  /** Dock, scatter or regroup elements along individual arcs on one shared clock. */
  formation(members: FormationMember[], opts: GroupOptions = {}): this {
    return this.choreograph(members.map(m => m.target), opts, (i) => {
      const { x, y, scale, bend = [0, 0], layer } = members[i];
      if (![x, y].every(Number.isFinite) || !pair(bend) ||
          (scale !== undefined && (!Number.isFinite(scale) || scale < 0)) ||
          (layer !== undefined && !Number.isSafeInteger(layer)))
        throw new MotionError("formation needs finite positions and bend, nonnegative scale and an integer layer.");
      const props: Tween["props"] = { x: [null, x], y: [null, y] };
      if (scale !== undefined) props.scale = [null, scale];
      if (layer !== undefined) props.layer = [null, layer];
      return { trajectory: { kind: "arc", bend: [...bend] }, props };
    });
  }

  private choreograph(list: string[], opts: GroupOptions, member: (i: number) => { props: Tween["props"]; trajectory: Trajectory }): this {
    const ids = list.map(t => this.id(t));
    if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !id.startsWith(this.scene + ".") || id.endsWith(".")))
      throw new MotionError("Choose distinct targets in this scene for the group.");
    const start = this.startOf(opts);
    const offsets = this.targetOffsets(list.length, { stagger: opts.stagger ?? 0 });
    const duration = resolveDuration(opts.duration ?? "slow");
    if (!Number.isFinite(duration) || duration <= 0) throw new MotionError("Group duration must be positive.");
    const { spec, name } = resolveEase(opts.ease ?? "inOut");
    const group = this.scene + "#" + ++this.calls;
    ids.map((target, i) => ({
      target, group, kind: "move" as const, start: round(start + offsets[i]), duration,
      ease: fitEase(spec, name, duration), easeName: name, allow: opts.allow, squash: opts.squash,
      ...member(i),
    })).forEach(move => this.push(move));
    return this;
  }

  /**
   * Move an element (typically a Cursor) through waypoints, offsets in px from
   * its layout position. Each leg eases in-out; legs chain with a short hold
   * unless a waypoint has its own `at`.
   */
  path(
    target: string,
    points: Array<{ x: number; y: number; at?: At; duration?: number | DurationToken; hold?: number }>,
    opts: { at?: At; duration?: number | DurationToken; ease?: EaseToken | EaseSpec; hold?: number } = {},
  ): this {
    const { spec, name } = resolveEase(opts.ease ?? "inOut");
    let t = this.time(opts.at);
    for (const p of points) {
      const start = p.at !== undefined ? this.time(p.at) : t;
      const duration = resolveDuration(p.duration ?? opts.duration ?? "slow");
      this.push({
        target: this.id(target),
        kind: "move",
        start,
        duration,
        ease: fitEase(spec, name, duration),
        easeName: name,
        props: { x: [null, p.x], y: [null, p.y] },
      });
      t = round(start + duration + (p.hold ?? opts.hold ?? 0.12));
    }
    return this;
  }

  /**
   * A click: the pointer presses at the instant tier and springs back on the
   * responsive one, and a focus-coloured ring opens from its tip (`<target>-ripple`).
   */
  click(target: string, opts: { at?: At; snap?: Snap; ripple?: boolean } = {}): this {
    const at = this.startOf(opts);
    const id = this.id(target);
    const back = naturalDuration(eases.responsive) ?? durations.responsive;
    this.push({ target: id, kind: "emphasis", start: at, duration: durations.instant, ease: eases.out, easeName: "out", props: { scale: [null, 0.9] }, preset: "click" });
    this.push({ target: id, kind: "emphasis", start: round(at + durations.instant), duration: back, ease: eases.responsive, easeName: "responsive", props: { scale: [null, 1] }, preset: "click" });
    if (opts.ripple !== false) {
      this.push({
        target: `${id}-ripple`,
        kind: "emphasis",
        start: at,
        duration: durations.slow,
        ease: eases.out,
        easeName: "out",
        props: { scale: [0.4, 1.4], opacity: [0.8, 0] },
        preset: "click",
      });
    }
    return this;
  }

  /**
   * Type text on, character by character, at a human rate (default 22 chars/s). A field with a
   * caret (an <Input>'s text) types by its content, so the caret follows the last key instead of
   * waiting at the end of the whole string; the caret blinks once the text is in.
   */
  type(target: string, opts: { at?: At; cps?: number } = {}): this {
    const d = this.dataOf?.(this.id(target));
    if (d?.caret && d.tape) {
      const caret = d.caret.slice(d.caret.indexOf(".") + 1);
      return this.retype(target, [d.tape], { at: opts.at, cps: opts.cps, caret });
    }
    return this.enter(target, "typeOn", { at: opts.at, split: "chars", stagger: round(1 / (opts.cps ?? 22)) });
  }

  /**
   * Type a phrase, hold it, delete it key by key and type the next, in one text element (the
   * ending after a fixed lead-in: "Your website is ▍ranking #1"). Each phrase holds long enough
   * to read (≈17 chars/s, the `retype-hold` lint) unless `hold` says otherwise; a phrase with its
   * own `at` starts typing then, and the one before it is deleted just in time. The last phrase
   * stays unless `clear`. With `caret`, that element blinks while a phrase holds and stays solid
   * while keys are pressed. With `accent`, each phrase types in the accent's text tone, like live
   * input, and settles to its ink as it lands: a deliberate exception to litt's P1 (no accent word in
   * copy), for a brief that asks for that look. Copy comes from the storyboard: `[text.e1, text.e2, …]`.
   */
  retype(
    target: string,
    phrases: Array<string | { text: string; at?: At; hold?: number }>,
    opts: { at?: At; snap?: Snap; cps?: number; deleteCps?: number; hold?: number; gap?: number; clear?: boolean; caret?: string; accent?: boolean; allow?: string[] } = {},
  ): this {
    if (!phrases.length) throw new MotionError(`[${this.scene}] m.retype("${target}") needs at least one phrase.`);
    const list = phrases.map((p) => (typeof p === "string" ? { text: p } : p));
    const tape = list.map((p) => p.text);
    const cps = opts.cps ?? 22;
    const deleteCps = opts.deleteCps ?? cps * 2.5;
    const id = this.id(target);
    const push = (from: number, n: number, start: number, duration: number) =>
      this.push({ target: id, kind: "emphasis", start, duration, ease: eases.linear, easeName: "linear", props: { typed: [from, from + n] }, preset: "retype", tape, allow: opts.allow });
    // A person's cadence, not a metronome: the phrase takes its time (n / cps), spent unevenly —
    // a beat before each word, a little more on a space, each key ±20% (seeded by the phrase, so
    // every render types it the same way). One tween per key; returns when the last one lands.
    const typeKeys = (from: number, text: string, start: number, total: number) => {
      const chars = [...text];
      const seed = chars.reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
      const w = chars.map((ch, i) => (ch === " " ? 1.3 : 1) * (i > 0 && chars[i - 1] === " " ? 1.5 : 1) * (0.8 + 0.4 * ((((i + 1) * 2654435761 + seed) >>> 0) % 1000) / 1000));
      const sum = w.reduce((a, b) => a + b, 0);
      let t = start;
      chars.forEach((_, i) => {
        const d = round((total * w[i]) / sum);
        push(from + i, 1, t, d);
        t = round(t + d);
      });
      return t;
    };
    let key = 0;
    let free = this.startOf(opts);
    list.forEach((p, i) => {
      const n = [...p.text].length;
      const start = p.at !== undefined ? this.time(p.at) : free;
      if (start < free - 1e-6) throw new MotionError(`[${this.scene}] m.retype("${target}"): phrase ${i} ("${p.text}") starts at ${start}s, before the phrase before it is deleted (${round(free)}s).`);
      const typed = typeKeys(key, p.text, start, round(n / cps));
      key += n;
      if (opts.accent) {
        // Live input: the keys land in the accent, and the phrase settles to its ink once typed.
        this.push({ target: id, kind: "emphasis", start, duration: 0, ease: eases.linear, easeName: "linear", props: { accent: [0, 1] }, preset: "retype" });
        this.push({ target: id, kind: "emphasis", start: typed, duration: durations.snap, ease: eases.out, easeName: "out", props: { accent: [1, 0] }, preset: "retype" });
      }
      const last = i === list.length - 1;
      if (last && !opts.clear) {
        if (opts.caret) this.blink(opts.caret, { at: typed });
        return;
      }
      const deleting = round(n / deleteCps);
      const next = last ? undefined : list[i + 1].at;
      const hold = p.hold ?? opts.hold ?? Math.ceil(Math.max(SETTLED_HOLD, readTime(n) - 0.7 * (typed - start)) * 100) / 100;
      const del = next !== undefined ? round(this.time(next) - (opts.gap ?? RETYPE_GAP) - deleting) : round(typed + hold);
      if (del < typed) throw new MotionError(`[${this.scene}] m.retype("${target}"): phrase ${i + 1} starts before "${p.text}" finishes typing — move its "at" later.`);
      if (opts.caret && del > typed) this.blink(opts.caret, { at: typed, until: del });
      push(key, n, del, deleting);
      key += n;
      free = round(del + deleting + (opts.gap ?? RETYPE_GAP));
    });
    return this;
  }

  /**
   * Flip a `<Cycle>` through its words in place: each step the word on show leaves upward behind
   * the slot's clip as the next rises into it. Steps fall every `every` seconds from `at`, or at
   * `times` (one per step: beats, `"beat:4"`…). The last word stays.
   */
  cycle(
    target: string,
    opts: { at?: At; every?: number; times?: At[]; snap?: Snap; ease?: EaseToken | EaseSpec; duration?: number | DurationToken; allow?: string[] } = {},
  ): this {
    const n = this.countOf(target, "Cycle");
    const first = this.startOf(opts);
    for (let k = 0; k < n - 1; k++) {
      const at = opts.times?.[k] !== undefined ? this.time(opts.times[k]) : round(first + k * (opts.every ?? 0.5));
      const group = `${this.scene}#${++this.calls}`;
      const step = { at, ease: opts.ease, duration: opts.duration, allow: opts.allow };
      this.flip(`${target}-${k}`, "exit", "cycle", { yPct: [0, -CYCLE_TRAVEL] }, step, group);
      this.flip(`${target}-${k + 1}`, "enter", "cycle", { yPct: [CYCLE_TRAVEL, 0] }, step, group);
    }
    return this;
  }

  /**
   * Notifications arrive in a `<NotificationStack>`, newest on top: the stack moves down one row as
   * one, and each new notification rides in from the row above, fading up, so the spacing never
   * changes and no card crosses another. Arrivals fall every `every` seconds from `at`, or at `times`.
   */
  stackIn(target: string, opts: { at?: At; every?: number; times?: At[]; snap?: Snap; ease?: EaseToken | EaseSpec; allow?: string[] } = {}): this {
    const n = this.countOf(target, "NotificationStack");
    const pitch = Number(this.dataOf?.(this.id(target))?.pitch);
    if (!(pitch > 0)) throw new MotionError(`[${this.scene}] m.stackIn("${target}") needs a <NotificationStack ct="${target}"> (it reads the row pitch from it).`);
    const first = this.startOf(opts);
    // Items lay out newest on top; while only arrivals 0…j are in, the whole stack sits n-1-j rows up.
    const rest = (j: number) => round((j - (n - 1)) * pitch);
    for (let j = 0; j < n; j++) {
      const at = opts.times?.[j] !== undefined ? this.time(opts.times[j]) : round(first + j * (opts.every ?? 0.5));
      const group = `${this.scene}#${++this.calls}`;
      const step = { at, ease: opts.ease };
      // The arrival travels one row, as far as every card below it moves: the stack's step, not a throw.
      this.flip(`${target}-${j}`, "enter", "stackIn", { y: [rest(j) - pitch, rest(j)], opacity: [0, 1] }, { ...step, allow: [...(opts.allow ?? []), "travel-too-far"] }, group);
      for (let i = 0; i < j; i++) this.flip(`${target}-${i}`, "move", "stackIn", { y: [null, rest(j)] }, { ...step, allow: opts.allow }, group);
    }
    return this;
  }

  /**
   * Fill a `<Ring>` and count its number with it: one start, one duration, one ease, so the arc
   * and the figure always agree. Fills from `from` (default 0) to the ring's own value.
   */
  ring(target: string, opts: { from?: number; to?: number; at?: At; snap?: Snap; duration?: number | DurationToken; ease?: EaseToken | EaseSpec; allow?: string[] } = {}): this {
    const data = this.dataOf?.(this.id(target));
    const max = Number(data?.max);
    if (!(max > 0)) throw new MotionError(`[${this.scene}] "${target}" is not a <Ring> in this scene's view.`);
    const from = opts.from ?? 0;
    const to = opts.to ?? Number(data!.value);
    const timing = { at: this.startOf(opts), duration: opts.duration ?? ("linger" as const), ease: opts.ease ?? ("out" as const), allow: opts.allow };
    this.tween(`${target}-arc`, { draw: [from / max, to / max] }, { ...timing, kind: "emphasis" });
    return this.counter(target, { ...timing, from, to, suffix: data!.suffix });
  }

  /**
   * A `<DotGrid>` on a wave: `"fill"` brings the cells in (from 40% size, fading up) or, when the
   * grid has a before (`from`), lights each cell from its before ink up to its value; `"dots"`
   * turns the squares into circles sized by their values; `"grow"` brings each cell in as a small
   * dot ahead of the wave that then swells into its square (the leading edge reads as dots). The
   * wave crosses the grid in `span` seconds (default 0.8), column by column (`wave: "left"`) or
   * corner to corner (`"diagonal"`).
   */
  grid(
    target: string,
    mode: "fill" | "dots" | "grow",
    opts: { at?: At; snap?: Snap; span?: number; wave?: "left" | "diagonal"; ease?: EaseToken | EaseSpec; duration?: number | DurationToken; allow?: string[] } = {},
  ): this {
    const n = this.countOf(target, "DotGrid");
    const data = this.dataOf!(this.id(target))!;
    const rows = Number(data.rows) || 1;
    const before = data.from === "1";
    const cols = Math.ceil(n / rows);
    const at = this.startOf(opts);
    const span = opts.span ?? 0.8;
    const steps = opts.wave === "diagonal" ? cols - 1 + rows - 1 : cols - 1;
    const group = `${this.scene}#${++this.calls}`;
    for (let i = 0; i < n; i++) {
      const c = Math.floor(i / rows);
      const step = opts.wave === "diagonal" ? c + (i % rows) : c;
      const cell = `${target}-${i}`;
      const start = round(at + (steps ? (span * step) / steps : 0));
      const timing = { at: start, ease: opts.ease, duration: opts.duration, allow: opts.allow };
      // With a before (`from`), the cells are there already: fill lights each one up to its value.
      if (mode === "fill" && before) this.flip(`${cell}-to`, "enter", "grid", { scale: [0.6, 1], opacity: [0, 1] }, timing, group);
      else if (mode === "fill") this.flip(cell, "enter", "grid", { scale: [0.4, 1], opacity: [0, 1] }, timing, group);
      else if (mode === "grow") {
        // The dot pops on the instant tier; the swell starts once it has landed.
        this.flip(cell, "enter", "grid", { scale: [0, GROW_DOT], radius: [50, 50], opacity: [0, 1] }, { at: start, ease: "out", duration: "instant", allow: opts.allow }, group);
        this.flip(cell, "move", "grid", { scale: [GROW_DOT, 1], radius: [50, CELL_RADIUS] }, { ...timing, at: round(start + GROW_LEAD) }, group);
      }
      else this.flip(cell, "move", "grid", { radius: [CELL_RADIUS, 50], scale: [1, dotScale(Number(this.dataOf!(this.id(cell))?.v) || 0)] }, timing, group);
    }
    return this;
  }

  /**
   * The pull-back reveal: the scene opens with a device's screen filling the frame (so a flat
   * scene before it can cut straight into its content), then the camera flies back until the
   * whole Window, Browser or Phone is in view. Put the device in the centre of the frame (Center
   * or a centred Safe). One fast move on the steep ease: it is the scene's reveal, so it may
   * outrun the camera's speed limit (`camera-too-fast` is allowed for it). Push in again later
   * with m.camera.
   */
  pullBack(device: string, opts: { at?: At; snap?: Snap; duration?: number | DurationToken; ease?: EaseToken | EaseSpec; allow?: string[] } = {}): this {
    const screen = this.dataOf?.(this.id(device))?.screen?.split(" ").map(Number);
    if (!screen || screen.length !== 4 || !(screen[2] > 0 && screen[3] > 0)) throw new MotionError(`[${this.scene}] m.pullBack("${device}") needs a <Window>, <Browser> or <Phone ct="${device}"> (it reads where the screen sits).`);
    const [dx, dy, w, h] = screen;
    // Cover: the screen fills the frame on both axes, its centre on the frame's centre.
    const s = Math.round(Math.max(this.frame.width / w, this.frame.height / h) * 10000) / 10000;
    return this.camera(
      { scale: [s, 1], x: [round(-s * dx), 0], y: [round(-s * dy), 0] },
      { at: opts.at, snap: opts.snap, duration: opts.duration ?? "slow", ease: opts.ease ?? "steep", allow: [...(opts.allow ?? []), "camera-too-fast"] },
    );
  }

  /**
   * Zoom the camera in on an element until it fills `fill` of the frame (default 0.6; above 1 is a
   * macro, the element bigger than the frame), centred as far as the scene's edge allows. Where the
   * element sits is measured by the runtime once, at the end of the move, so it works on any layout.
   * Back out with m.camera({ scale: [null, 1], x: [null, 0], y: [null, 0] }).
   */
  zoomTo(target: string, opts: { at?: At; snap?: Snap; fill?: number; duration?: number | DurationToken; ease?: EaseToken | EaseSpec; allow?: string[] } = {}): this {
    const fill = opts.fill ?? 0.6;
    if (!(fill > 0)) throw new MotionError(`[${this.scene}] m.zoomTo("${target}"): fill is the share of the frame the element fills, above 0.`);
    // A zoom reads as a camera when it eases in and out over time enough for its size (zoom-lunge).
    this.camera({ scale: [null, 1], x: [null, 0], y: [null, 0] }, { at: opts.at, snap: opts.snap, duration: opts.duration ?? "linger", ease: opts.ease ?? "inOut", allow: opts.allow });
    this.tweens[this.tweens.length - 1].measure = { kind: "focus", target: this.id(target), fill };
    return this;
  }

  /** How many parts a kit component rendered (its `data-ct-count`). */
  private countOf(target: string, component: string): number {
    const n = Number(this.dataOf?.(this.id(target))?.count);
    if (!(n >= 1)) throw new MotionError(`[${this.scene}] "${target}" is not a <${component}> in this scene's view.`);
    return n;
  }

  private flip(target: string, kind: TweenKind, preset: string, props: Partial<Record<PropName, PropRange>>, o: { at: number; ease?: EaseToken | EaseSpec; duration?: number | DurationToken; allow?: string[] }, group: string) {
    const { spec: token, name } = resolveEase(o.ease ?? "responsive");
    const duration = o.duration !== undefined ? resolveDuration(o.duration) : (naturalDuration(token) ?? durations.responsive);
    this.push({ target: this.id(target), group, kind, start: o.at, duration, ease: fitEase(token, name, duration), easeName: name, props, preset, allow: o.allow });
  }

  /** Caret blink (soft, deterministic) between `at` and `until` — the one loop litt allows. */
  blink(target: string, opts: { at?: At; until?: At; period?: number } = {}): this {
    return this.loop(target, { opacity: 1.6 }, { period: opts.period ?? 1.0, phase: 0.25, at: opts.at, until: opts.until, blink: true });
  }

  /** Count a number up/down inside a text element. */
  counter(target: string, opts: CounterOptions): this {
    const { spec, name } = resolveEase(opts.ease ?? "out");
    const duration = resolveDuration(opts.duration ?? "linger");
    this.push({
      target: this.id(target),
      kind: "emphasis",
      start: this.startOf(opts),
      duration,
      ease: fitEase(spec, name, duration),
      easeName: name,
      props: { counter: [opts.from ?? 0, opts.to] },
      counter: {
        decimals: opts.decimals ?? 0,
        prefix: opts.prefix,
        suffix: opts.suffix,
        separator: opts.separator ?? ",",
      },
      allow: opts.allow,
    });
    return this;
  }

  private preset(targets: string | string[], presetName: PresetName, opts: PresetCallOptions): this {
    const def = allPresets[presetName];
    if (!def) throw new MotionError(`[${this.scene}] Unknown preset "${presetName}".`);
    const list = toList(targets);
    const start = this.startOf(opts);
    const offsets = this.targetOffsets(list.length, opts);
    const mask = opts.mask ?? (def.mask && opts.split ? true : undefined);
    const group = list.length > 1 ? `${this.scene}#${++this.calls}` : undefined;
    list.forEach((el, i) => {
      const fb = this.basesOf?.(this.id(el));
      const segments = def.segments({ ...opts, base: fb?.values, range: fb?.ranges });
      for (const seg of segments) {
        const { spec: token, name } = resolveEase(seg.fixed ? seg.ease : (opts.ease ?? seg.ease));
        const segDuration =
          opts.duration !== undefined && !seg.fixed
            ? resolveDuration(opts.duration)
            : token.type === "spring"
              ? (naturalDuration(token) ?? resolveDuration(seg.duration))
              : def.kind === "exit" && seg.duration === "exit"
                ? this.exitDuration(this.id(el))
                : resolveDuration(seg.duration);
        this.push({
          target: this.id(el),
          group,
          kind: def.kind,
          start: round(start + offsets[i] + (seg.offset ?? 0)),
          duration: segDuration,
          ease: fitEase(token, name, segDuration),
          easeName: name,
          props: seg.props,
          preset: presetName,
          ...this.splitFields(opts.split, opts.stagger, mask),
          allow: opts.allow,
          squash: seg.fixed ? undefined : opts.squash,
        });
      }
    });
    return this;
  }

  /**
   * litt: an exit runs at 0.75× its entrance's visual time (the spring's, or
   * the tween's), within instant … the expressive exit. No entrance declared
   * yet: the expressive exit.
   */
  private exitDuration(target: string): number {
    // The entrance's visual time is its movement: not a zero-length cut-on, not a whip's blur bell.
    const blurOnly = (t: Tween) => Object.keys(t.props).every((p) => p === "blur" || p === "blurX" || p === "blurY");
    const enter = [...this.tweens].reverse().find((t) => t.target === target && t.kind === "enter" && t.duration > 0.01 && !blurOnly(t));
    if (!enter) return durations.exit;
    const visual = visualOf(enter.ease) ?? enter.duration;
    return round(Math.min(durations.exit, Math.max(durations.instant, EXIT_FACTOR * visual)));
  }

  /** Offsets when several targets share one call: staggered unless the stagger is used for split parts. */
  private targetOffsets(n: number, opts: { split?: SplitMode; stagger?: StaggerSpec }): number[] {
    if (n <= 1) return [0];
    if (opts.split) return new Array(n).fill(0);
    const s = resolveStagger(opts.stagger ?? "list");
    return staggerOffsets(n, s.each, s.from);
  }

  private splitFields(split: SplitMode | undefined, stagger: StaggerSpec | undefined, mask: boolean | undefined) {
    if (!split) return {};
    const s = resolveStagger(stagger ?? DEFAULT_SPLIT_STAGGER[split]);
    return { split, stagger: { each: s.each, from: s.from, name: s.name }, ...(mask ? { mask: true } : {}) };
  }

  /** Extra time a split tween takes until its last part starts (estimated parts; unknown → assume 8). */
  private splitSpan(t: Tween): number {
    if (!t.split || !t.stagger) return 0;
    const n = this.partsOf?.(t.target, t.split) ?? 8;
    const offsets = staggerOffsets(Math.max(1, n), t.stagger.each, t.stagger.from);
    return Math.max(0, ...offsets);
  }

  private push(t: Tween) {
    if (!Number.isFinite(t.start)) throw new MotionError(`[${this.scene}] ${t.target} starts at a time that is not a number.`);
    if (t.start < 0) throw new MotionError(`[${this.scene}] ${t.target} starts before the scene (${t.start}s).`);
    if (!(t.duration >= 0)) throw new MotionError(`[${this.scene}] ${t.target} has an invalid duration.`);
    const clean = Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as unknown as Tween;
    this.tweens.push(clean);
  }
}

/** Per-index delays for a stagger, in seconds. */
export function staggerOffsets(n: number, each: number, from: StaggerFrom): number[] {
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, i) => {
    switch (from) {
      case "start":
        return i * each;
      case "end":
        return (n - 1 - i) * each;
      case "center":
        return Math.abs(i - mid) * each;
      case "edges":
        return (mid - Math.abs(i - mid)) * each;
    }
  }).map(round);
}

function pair(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
}

function toList(targets: string | string[]): string[] {
  return Array.isArray(targets) ? targets : [targets];
}

function normalizeProps(props: Partial<Record<PropName, PropRange | number>>): Partial<Record<PropName, PropRange>> {
  const out: Partial<Record<PropName, PropRange>> = {};
  for (const [k, v] of Object.entries(props) as [PropName, PropRange | number][]) {
    out[k] = typeof v === "number" ? [null, v] : v;
  }
  return out;
}

export function round(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export { staggers };
