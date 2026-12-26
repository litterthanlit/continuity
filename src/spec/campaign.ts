import { z } from "zod";
import type { MusicGrid } from "../audio/grid.js";
import { inBoard, ASPECTS, BeatSchema, MusicSchema, SceneSchema, StoryboardSchema, parseStoryboard, type Aspect } from "./storyboard.js";

const aspect = z.enum(Object.keys(ASPECTS) as [Aspect, ...Aspect[]]);
const soundSheet = z
  .string()
  .regex(/^(?!\/)(?!.*\.\.)[\w./ -]+\.json$/, "a JSON cue sheet path inside the project, e.g. sound-6s.json")
  .refine(p => !inBoard(p), { error: issue => String(issue.input) + " cannot come from board/; keep it beside storyboard.json" });
const shot = z.object({
  id: SceneSchema.shape.id,
  duration: z.number().positive().max(60).optional(),
  beats: z.array(BeatSchema).optional(),
  transition: SceneSchema.shape.transition.nullable(),
  review: z.array(z.object({
    at: z.number().nonnegative(),
    elements: z.array(z.string().regex(/^[a-z][\w-]*$/i)).min(1),
  }).strict()).default([]),
}).strict();

export const campaignSchema = z.object({
  aspects: z.array(aspect).min(1).max(4),
  extraScenes: z.array(SceneSchema).default([]),
  cuts: z.array(z.object({
    seconds: z.number().int().positive().max(300),
    intent: z.string().trim().min(3),
    shots: z.array(shot).min(1),
    music: MusicSchema.optional(),
    sound: soundSheet.optional(),
  }).strict()).min(1).max(12),
}).strict();

export function campaignPlans(board: unknown, manifest: unknown, grids?: ReadonlyMap<number, MusicGrid>) {
  const base = StoryboardSchema.parse(board);
  const campaign = campaignSchema.parse(manifest);
  const pool = [...base.scenes, ...campaign.extraScenes];
  const byId = new Map(pool.map(s => [s.id, s]));
  if (pool.length !== byId.size || new Set(campaign.aspects).size !== campaign.aspects.length ||
      new Set(campaign.cuts.map(c => c.seconds)).size !== campaign.cuts.length) {
    throw new Error("Campaign scene IDs, aspects and cut lengths must be unique");
  }
  return campaign.cuts.flatMap(({ seconds, shots, intent, music, sound }) => {
    const reviews = shots.flatMap(s => s.review.map(r => ({ scene: s.id, ...r })));
    if (!reviews.length) throw new Error(`${seconds}s needs at least one review point`);
    const scenes = shots.map(({ id, duration, beats, transition }, i) => {
      const source = byId.get(id);
      if (!source) throw new Error("Unknown campaign scene " + id);
      // A transition belongs to a particular join, never carry it to a new neighbor.
      const original = base.scenes.findIndex(s => s.id === id);
      const sameJoin = original >= 0 && shots[i+1] && base.scenes[original+1]?.id === shots[i+1].id;
      return { ...source, duration: duration ?? source.duration, beats: beats ?? source.beats,
        transition: transition === undefined && sameJoin ? source.transition : transition ?? undefined };
    });
    return campaign.aspects.map(aspect => {
      // Never carry master music or bpm; only opt-in per-cut sound enters the variant storyboard.
      const storyboard = { ...base, scenes, music, bpm: undefined,
        format: { ...base.format, aspect, campaign: { seconds, intent, reviews } } };
      const parsed = parseStoryboard(storyboard,{grid:grids?.get(seconds)});
      if (!parsed.ok) throw new Error(`${seconds}s: ${parsed.issues.join(", ")}`);
      return { seconds, aspect, storyboard, sound, resolved: parsed.value };
    });
  });
}

// Conservative working margins in source pixels. The portrait layout leaves
// room for the vertical action rail and bottom caption area.
export function campaignFrame(aspect: Aspect) {
  const { width, height } = ASPECTS[aspect];
  const [l,t,r,b] = {
    "16:9": [.06,.07,.06,.07], "9:16": [.08,.12,.14,.20],
    "1:1": [.07,.07,.07,.09], "4:5": [.07,.08,.07,.12],
  }[aspect];
  const left = Math.ceil(l*width), top = Math.ceil(t*height);
  const right = width - Math.ceil(r*width), bottom = height - Math.ceil(b*height);
  return { left, top, right, bottom, width: right-left, height: bottom-top, cx: (left+right)/2, cy: (top+bottom)/2 };
}
