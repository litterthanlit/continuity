import { posix } from "node:path";
import { z } from "zod";
import { musicAt, indexAt, onFrame, pointAt, type MusicGrid, type OnMusic } from "../audio/grid.js";
import { REGISTERS } from "../motion/register.js";
import { eases } from "../motion/tokens.js";
import { DIRS, isCut, TRANSITION_DEFS, TRANSITIONS, type TransitionParam } from "../motion/transitions.js";
import { KIT_NAMES } from "../themes/kits.js";
import { nearest } from "./nearest.js";

export const ASPECTS = {
  "16:9": { width: 1920, height: 1080 },
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
} as const;
export type Aspect = keyof typeof ASPECTS;

/** An object that reports a key it does not know, instead of dropping it and rendering with the default. */
export function strict<S extends z.core.$ZodShape>(shape: S) {
  const known = Object.keys(shape);
  return z.strictObject(shape, {
    error: (issue) =>
      issue.code === "unrecognized_keys"
        ? issue.keys
            .map((key) => {
              const meant = nearest(key, known);
              return `unknown key "${key}" (${meant ? `did you mean "${meant}"?` : `known: ${known.join(", ")}`})`;
            })
            .join("; ")
        : undefined,
  });
}

const id = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, "use lowercase kebab-case ids (a-z, 0-9, -), starting with a letter");

/** A moment on the music, counted from the scene's start (0-based): its Nth beat (fractional = between beats), bar, or hit. */
export const OnMusicSchema = z.union([
  z.object({ beat: z.number().min(0) }).strict(),
  z.object({ bar: z.number().min(0) }).strict(),
  z.object({ hit: z.number().int().min(0) }).strict(),
]);

export const LAUNCH_BEATS = ["hook", "action", "result", "payoff"] as const;
export const BeatSchema = strict({
  /** Opt into launch review. Mark the first visible instance of each moment. */
  launch: z.enum(LAUNCH_BEATS).optional(),
  id: z.string().regex(/^[a-z][\w-]*$/i, "beat ids are short words like b1, land, cta"),
  /** Seconds into the scene, or a moment on the music ({ "beat": 2 }, { "bar": 1 }, { "hit": 0 }). */
  at: z.union([z.number().min(0), OnMusicSchema]),
  note: z.string().optional(),
});

/**
 * The soundtrack (docs/decisions/0008). The build analyses it (beats, bars, hits) so scenes can be
 * timed in beats and motion can land on them, and the render mixes it in.
 */
export function inBoard(path: string) {
  return /^board(?:\/|$)/.test(posix.normalize(path).toLowerCase());
}

export const MusicSchema = strict({
  /** Audio file inside the project, e.g. "assets/music.wav" (WAV keeps sample-exact timing). */
  src: z.string().regex(/^(?!\/)(?!.*\.\.)[\w./ -]+$/, "a path inside the project, e.g. assets/music.wav").refine(p => !inBoard(p), { error: issue => String(issue.input) + " cannot come from board/; put it in assets/" }),
  /** Video time (s) where the track starts playing. */
  start: z.number().min(0).default(0),
  /** Track time (s) at that moment — skip an intro. */
  offset: z.number().min(0).default(0),
  volume: z.number().min(0).max(1).default(1),
  fadeIn: z.number().min(0).max(10).optional(),
  fadeOut: z.number().min(0).max(10).optional(),
  /**
   * Where the music stops dead, so an end card can land in silence: a moment in a scene —
   * `{ "scene": "end" }` (when the cut or transition into it has landed), `{ "scene": "end", "at":
   * 0.5 }` (seconds from the scene's start), `{ "scene": "end", "at": { "beat": 2 } }` — or video seconds. A 10 ms fade takes the click off the cut; `fadeOut`
   * replaces it with a longer one that ends there.
   */
  stop: z.union([z.number().min(0), z.object({ scene: id, at: z.union([z.number().min(0), OnMusicSchema]).optional() }).strict()]).optional(),
  /** Force the tempo when the analysis hears it wrong (half/double time). */
  bpm: z.number().min(40).max(240).optional(),
  /** Force the bar phase: a track time (s) that is a downbeat. */
  downbeat: z.number().min(0).optional(),
  beatsPerBar: z.number().int().min(2).max(12).default(4),
  /** Set false for foley or sparse sound-design mixes timed in seconds (keeps onset detection for av-sync without enforcing a beat grid). */
  beatGrid: z.boolean().optional(),
});
export type MusicSpec = z.infer<typeof MusicSchema>;

const PARAMS: readonly TransitionParam[] = ["ease", "dir", "angle", "feather", "blur", "pairs", "squash", "arc", "via", "distance", "layers"];

/** Transition into the next scene. Parameters are validated per type (TRANSITION_DEFS); duration defaults per type. */
export const TransitionSchema = strict({
  type: z.enum(TRANSITIONS),
  duration: z.number().min(0).max(2).optional(),
  ease: z
    .union([z.enum(Object.keys(eases) as [keyof typeof eases, ...Array<keyof typeof eases>]), z.tuple([z.number(), z.number(), z.number(), z.number()])])
    .optional(),
  dir: z.enum(DIRS).optional(),
  angle: z.number().min(-360).max(360).optional(),
  feather: z.number().min(0).max(50).optional(),
  blur: z.union([z.boolean(), z.number().min(0).max(200)]).optional(),
  pairs: z.array(z.union([z.string().regex(/^[a-z][\w-]*$/i), z.tuple([z.string().regex(/^[a-z][\w-]*$/i), z.string().regex(/^[a-z][\w-]*$/i)])])).min(1).max(4).optional(),
  squash: z.number().min(0).max(0.5).optional(),
  arc: z.number().min(-0.5).max(0.5).optional(),
  via: z.string().regex(/^[a-z][\w-]*$/i).optional(),
  distance: z.number().min(1).max(100).optional(),
  layers: z.boolean().optional(),
})
  .superRefine((t, ctx) => {
    const def = TRANSITION_DEFS[t.type];
    for (const p of PARAMS) {
      if (t[p] !== undefined && !def.params.includes(p)) {
        ctx.addIssue({ code: "custom", path: [p], message: `${t.type} has no "${p}" parameter (it takes: ${def.params.join(", ") || "none"})` });
      }
    }
    if ((t.type === "morph" || t.type === "match") && !t.pairs) {
      ctx.addIssue({ code: "custom", path: ["pairs"], message: `${t.type} needs the elements that carry the cut: "pairs": ["logo"] or [["title", "card"]]` });
    }
    if (t.type === "portal" && !t.via) {
      ctx.addIssue({ code: "custom", path: ["via"], message: 'portal needs the element the camera goes through: "via": "card" (the outgoing scene\'s; with dir out, the incoming scene\'s)' });
    }
    if (t.dir && def.dirs && !def.dirs.includes(t.dir)) {
      ctx.addIssue({ code: "custom", path: ["dir"], message: `${t.type} runs ${def.dirs.join(" or ")}, not ${t.dir}` });
    }
  })
  .transform((t) => ({ ...t, duration: t.duration ?? TRANSITION_DEFS[t.type].duration }));

export const ElementSchema = strict({
  id: z.string().regex(/^[a-z][\w-]*$/i),
  role: z
    .enum(["headline", "title", "body", "label", "caption", "cta", "stat", "logo", "ui", "decor", "media"])
    .optional(),
  /** Coarse placement on a 6×6 grid, columns A–F, rows 1–6 (e.g. "B2", "C3:D4"). */
  anchor: z.string().regex(/^[A-F][1-6](:[A-F][1-6])?$/).optional(),
  note: z.string().optional(),
});
/** An element's role: what it is in the frame (layered handoffs give each role its depth). */
export type ElementRole = NonNullable<z.infer<typeof ElementSchema>["role"]>;

export const SceneSchema = strict({
  id,
  /**
   * Seconds, including any transition overlap into the next scene — or, with music, a span of it:
   * `{ "beats": 8 }` / `{ "bars": 2 }`, so the cut into the next scene lands on that beat.
   */
  duration: z.union([z.number().positive().max(60), z.object({ beats: z.number().positive().max(512) }).strict(), z.object({ bars: z.number().positive().max(128) }).strict()]),
  /** The single thing this scene must make the viewer feel or understand. */
  intent: z.string().min(3),
  beats: z.array(BeatSchema).default([]),
  /** On-screen copy keyed by element id. Views read it as `ctx.text.<id>`. */
  text: z.record(z.string(), z.string()).default({}),
  elements: z.array(ElementSchema).default([]),
  /** Director's motion notes for the builder (presets, rhythm, camera). */
  motion: z.string().optional(),
  /** Transition into the NEXT scene. Omit for a hard cut. */
  transition: TransitionSchema.optional(),
  /** Type kit for this scene only (galleries, a deliberate chapter break). Usually set once at the top. */
  type: z.enum(KIT_NAMES).optional(),
  /** Register for this scene only: one energetic chapter (a montage) in a calm video, or a calm hold in a reel. */
  register: z.enum(REGISTERS).optional(),
});

export const StoryboardSchema = strict({
  $schema: z.string().optional(),
  title: z.string().min(1),
  /** One-sentence logline: who it's for and what it should make them do. */
  logline: z.string().optional(),
  format: strict({
    campaign: strict({
      seconds: z.number().int().positive(),
      intent: z.string().min(3),
      reviews: z.array(strict({ scene: id, at: z.number().nonnegative(),
        elements: z.array(z.string().regex(/^[a-z][\w-]*$/i)).min(1) })).min(1),
    }).optional(),
    aspect: z.enum(Object.keys(ASPECTS) as [Aspect, ...Aspect[]]),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).default(30),
  }),
  theme: z.string().default("litt-dark"),
  /** Type kit. litt is the only one; a brand theme.ts can pin a defineKit() variant. */
  type: z.enum(KIT_NAMES).optional(),
  /**
   * How loud litt speaks (docs/decisions/0007): `calm` (default — launches, features, statements)
   * or `energetic` (brand reels, montages, collage-led social cuts). The lint's motion bounds follow it.
   */
  register: z.enum(REGISTERS).optional(),
  /** A bare musical grid for cutting on the beat, when there is no `music` to analyse. */
  bpm: z.number().positive().optional(),
  /** The soundtrack: analysed for beats, mixed into the render. */
  music: MusicSchema.optional(),
  scenes: z.array(SceneSchema).min(1),
});

type RawScene = z.infer<typeof SceneSchema>;
/** A story beat with its time resolved to scene seconds (`on`: the music moment it was written as). */
export interface BeatSpec {
  launch?: (typeof LAUNCH_BEATS)[number];
  id: string;
  at: number;
  note?: string;
  on?: OnMusic;
}
/** A scene with its duration resolved to seconds (`span`: the music it was timed to). */
export type SceneSpec = Omit<RawScene, "duration" | "beats"> & { duration: number; beats: BeatSpec[]; span?: { beats: number } | { bars: number } };
export type Storyboard = Omit<z.infer<typeof StoryboardSchema>, "scenes"> & { scenes: SceneSpec[] };

export interface SceneTiming {
  id: string;
  start: number;
  duration: number;
  /** Overlap with the next scene (transition length), 0 for cuts. */
  overlapNext: number;
}

/** Global scene start times: each scene starts where the previous one's transition begins. */
export function sceneTimings(sb: Storyboard): { scenes: SceneTiming[]; duration: number } {
  const out: SceneTiming[] = [];
  let t = 0;
  sb.scenes.forEach((s, i) => {
    const isLast = i === sb.scenes.length - 1;
    const overlap = !isLast && s.transition && !isCut(s.transition) ? s.transition.duration : 0;
    out.push({ id: s.id, start: round(t), duration: s.duration, overlapNext: overlap });
    t += s.duration - overlap;
  });
  const last = out[out.length - 1];
  return { scenes: out, duration: round(last.start + last.duration) };
}

/** Director's predictions in film seconds, including music timing and transition overlaps. */
export function launchPlan(sb: Storyboard) {
  if (!sb.scenes.some(s => s.beats.some(b => b.launch))) return;
  const { scenes, duration } = sceneTimings(sb);
  const beats = sb.scenes.flatMap((s, i) => s.beats.flatMap(b => b.launch ? [{
    launch: b.launch, scene: s.id, beat: b.id, at: round(scenes[i].start + b.at), note: b.note,
  }] : []));
  return { duration, beats: beats.sort((a, b) => LAUNCH_BEATS.indexOf(a.launch) - LAUNCH_BEATS.indexOf(b.launch)) };
}

/**
 * The video time the music stops (`music.stop`), on the frame the cut is seen when it names a
 * scene. `grid` resolves a stop written as a moment on the music.
 */
export function musicStop(sb: Storyboard, grid?: MusicGrid): { at: number } | { issue: string } | undefined {
  const music = sb.music;
  if (music?.stop === undefined) return undefined;
  const { scenes, duration } = sceneTimings(sb);
  const stop = music.stop;
  let at: number;
  if (typeof stop === "number") at = stop;
  else {
    const i = scenes.findIndex((s) => s.id === stop.scene);
    if (i < 0) return { issue: `music.stop: there is no scene "${stop.scene}"` };
    const sc = scenes[i];
    // Without an `at`, the stop waits for the transition into the scene to land: the beat drops
    // as the end card is fully on screen, not as the move into it begins.
    const landed = sc.start + (i > 0 ? scenes[i - 1].overlapNext : 0);
    let t: number | undefined = stop.at === undefined ? landed : sc.start + (typeof stop.at === "number" ? stop.at : 0);
    if (stop.at !== undefined && typeof stop.at !== "number") t = grid ? musicAt(grid, stop.at, sc.start, 60 / grid.bpm) : undefined;
    if (t === undefined) return { issue: `music.stop: ${JSON.stringify(stop.at)} — the music has no such moment in "${stop.scene}"` };
    at = firstFrame(t, sb.format.fps) / sb.format.fps;
  }
  if (at <= music.start || at > duration) return { issue: `music.stop: ${round(at)}s is not while the music plays (from ${music.start}s to the video's end at ${duration}s)` };
  return { at: round(at) };
}

export function beatsOf(scene: SceneSpec): Record<string, number> {
  return Object.fromEntries(scene.beats.map((b) => [b.id, b.at]));
}

function round(n: number) {
  return Math.round(n * 10000) / 10000;
}

/**
 * Resolve music-timed durations and beats to seconds. A scene timed in beats or bars starts at the
 * grid point nearest its start and ends on the frame nearest the point `n` later, so its cut is on
 * the music.
 */
function resolveTiming(sb: z.infer<typeof StoryboardSchema>, grid: MusicGrid | undefined, issues: string[]): Storyboard {
  // A track with no tempo to count (silence, a pad, a stinger) analyses to 0 bpm. Dividing by it made
  // every scene timed in beats infinitely long, with no finding; say so instead.
  const tempo = grid && grid.bpm > 0 ? grid.bpm : undefined;
  const counted = (at: unknown) => typeof at === "object" && at !== null && ("beat" in at || "bar" in at);
  if (grid && !tempo && sb.scenes.some((s) => typeof s.duration !== "number" || s.beats.some((b) => counted(b.at)))) {
    issues.push('music: no tempo could be found in the track, so nothing can be counted in beats or bars — set "bpm" on "music", or time the scenes in seconds');
  }
  const step = 60 / (tempo ?? sb.bpm ?? 120);
  const fps = sb.format.fps;
  let t = 0;
  const scenes = sb.scenes.map((s, i): SceneSpec => {
    const isLast = i === sb.scenes.length - 1;
    const overlap = !isLast && s.transition && !isCut(s.transition) ? s.transition.duration : 0;
    let duration: number;
    if (typeof s.duration === "number") duration = s.duration;
    else if (!grid) {
      issues.push(`scenes.${i}.duration: counts ${"beats" in s.duration ? "beats" : "bars"}, but the storyboard has no music`);
      duration = 1;
    } else {
      const bars = "bars" in s.duration;
      const pts = bars ? grid.bars : grid.beats;
      const each = bars ? step * grid.beatsPerBar : step;
      const k = Math.round(indexAt(pts, t, each));
      duration = round(onFrame(pointAt(pts, k + ("bars" in s.duration ? s.duration.bars : s.duration.beats), each), fps) - t + overlap);
      if (duration <= overlap) issues.push(`scenes.${i}.duration: ${JSON.stringify(s.duration)} is no time at this point in the music`);
    }
    const start = t;
    const beats = s.beats.map((b, j): BeatSpec => {
      if (typeof b.at === "number") return { ...b, at: b.at };
      const at = grid ? musicAt(grid, b.at, start, step) : undefined;
      if (at === undefined) {
        issues.push(`scenes.${i}.beats.${j}: ${JSON.stringify(b.at)} — ${grid ? "the music has no such moment in this scene" : "the storyboard has no music"}`);
        return { ...b, at: 0, on: b.at };
      }
      return { ...b, at: round(Math.max(0, onFrame(at, fps) - start)), on: b.at };
    });
    t += duration - overlap;
    return { ...s, duration, beats, ...(typeof s.duration === "number" ? {} : { span: s.duration }) };
  });
  return { ...sb, scenes };
}

/**
 * Validate and return either the storyboard (durations and beats in seconds) or readable issues.
 * `grid` is the analysed music, needed when scenes are timed in beats.
 */
export function parseStoryboard(raw: unknown, opts: { grid?: MusicGrid } = {}): { ok: true; value: Storyboard } | { ok: false; issues: string[] } {
  const parsed = StoryboardSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    };
  }
  const issues: string[] = [];
  const r = { data: resolveTiming(parsed.data, opts.grid, issues) };
  const stop = musicStop(r.data, opts.grid);
  if (stop && "issue" in stop) issues.push(stop.issue);
  const ids = new Set<string>();
  r.data.scenes.forEach((s, i) => {
    if (ids.has(s.id)) issues.push(`scenes.${i}.id: duplicate scene id "${s.id}"`);
    ids.add(s.id);
    for (const b of s.beats) {
      if (b.at > s.duration) issues.push(`scenes.${i}.beats: beat "${b.id}" at ${b.at}s is after the scene ends (${s.duration}s)`);
    }
    const isLast = i === r.data.scenes.length - 1;
    if (s.transition && !isLast) {
      const next = r.data.scenes[i + 1];
      if (s.transition.duration >= Math.min(s.duration, next.duration))
        issues.push(`scenes.${i}.transition: ${s.transition.duration}s is longer than one of the scenes it joins`);
    }
    // A scene's incoming and outgoing transitions both drive its root: they must not overlap.
    const prev = i > 0 ? r.data.scenes[i - 1].transition : undefined;
    const inD = prev && !isCut(prev) ? prev.duration : 0;
    const outD = s.transition && !isCut(s.transition) && !isLast ? s.transition.duration : 0;
    if (inD && outD && inD + outD > s.duration)
      issues.push(`scenes.${i}: its incoming (${inD}s) and outgoing (${outD}s) transitions overlap inside its ${s.duration}s — lengthen the scene or shorten a transition`);
  });
  const plan = launchPlan(r.data);
  if (plan) {
    let previous = 0;
    for (const role of LAUNCH_BEATS) {
      const matches = plan.beats.filter(b => b.launch === role);
      if (matches.length !== 1) {
        issues.push(`launch: mark exactly one ${role} beat`);
        continue;
      }
      const beat = matches[0];
      if (beat.at < previous) issues.push(`launch: ${role} is out of order after transition overlaps`);
      const end = r.data.scenes.some(s => s.beats.some(b => b.launch === role && b.at >= s.duration));
      if (end || firstFrame(beat.at, r.data.format.fps) >= firstFrame(plan.duration, r.data.format.fps))
        issues.push(`launch: ${role} must be inside a visible scene`);
      previous = beat.at;
    }
  }
  const campaign = r.data.format.campaign;
  if (campaign) {
    const length = sceneTimings(r.data).duration;
    if (Math.abs(length - campaign.seconds) > 0.00001) issues.push(`Expected ${campaign.seconds}s after overlaps, got ${length}s`);
    for (const point of campaign.reviews) {
      const sc = r.data.scenes.find(s => s.id === point.scene);
      if (!sc || point.at >= sc.duration) issues.push(`Invalid review time for ${point.scene} at ${point.at}s`);
    }
  }
  return issues.length ? { ok: false, issues } : { ok: true, value: r.data };
}

export function firstFrame(t: number, fps: number) {
  return Math.ceil(t * fps - 1e-6) || 0;
}
