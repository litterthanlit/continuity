import { z } from "zod";
import { ElementSchema, firstFrame, parseStoryboard, SceneSchema, sceneTimings, strict, type Storyboard } from "./storyboard.js";

const scene = SceneSchema.shape.id;
const offset = z.number().int().nonnegative().optional();
const lock = strict({
  scene, kind: z.enum(["picture", "audio", "copy", "timing"]), from: offset, to: offset,
}).superRefine((l, ctx) => {
  if ((l.kind === "copy" || l.kind === "timing") && (l.from !== undefined || l.to !== undefined))
    ctx.addIssue({ code: "custom", message: "Copy and timing locks cover the entire scene." });
  if (l.to !== undefined && l.to <= (l.from ?? 0))
    ctx.addIssue({ code: "custom", message: "Use a nonempty half-open interval of scene-local frames." });
});
const at = z.number().nonnegative().optional();
const edit = z.union([
  strict({ scene, at, frames: z.number().int().min(-3600).max(3600).refine(n => n !== 0, "Change the duration by at least one frame.") }),
  strict({ scene, at, text: z.record(ElementSchema.shape.id, z.string()).refine(t => Object.keys(t).length > 0, "Name an existing copy key.") }),
]);

export const revisionSchema = strict({
  version: z.literal(1),
  locks: z.array(lock).min(1).max(64),
  edits: z.array(edit).max(128),
}).superRefine(({ edits, locks }, ctx) => {
  const seen = new Set<string>();
  for (const [i, change] of edits.entries()) {
    for (const field of "frames" in change ? ["duration"] : Object.keys(change.text).map(key => "text." + key)) {
      const key = change.scene + "." + field;
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["edits", i], message: "Repeated edit to " + key });
      seen.add(key);
    }
  }
  for (const [i, l] of locks.entries()) {
    if (locks.slice(0, i).some(p => l.kind === p.kind && l.scene === p.scene &&
        (l.from ?? 0) < (p.to ?? Infinity) && (p.from ?? 0) < (l.to ?? Infinity)))
      ctx.addIssue({ code: "custom", path: ["locks", i], message: "Overlapping " + l.kind + " locks in " + l.scene });
  }
});
export type RevisionRequest = z.infer<typeof revisionSchema>;
export interface RevisionRange {
  kind: RevisionRequest["locks"][number]["kind"];
  scene: string;
  /** Absolute frame indices. The range ends just before start + count. */
  before: number;
  after: number;
  count: number;
}
export interface RevisionPlan {
  ok: boolean;
  conflicts: string[];
  alternatives: string[];
  ranges: RevisionRange[];
  changes: {
    scene: string; before: number; after: number; framesBefore: number; framesAfter: number;
    copyKeys: string[]; dependencies: string[];
  }[];
  fps: number;
  frames: number;
  projectedFrames: number;
  storyboard: Storyboard;
}

function clock(sb: Storyboard) {
  const { fps } = sb.format;
  const { scenes, duration } = sceneTimings(sb);
  const frames = firstFrame(duration, fps);
  return {
    frames,
    scenes: scenes.map(({ start, duration }, i) => {
      const frame = firstFrame(start, fps);
      const end = i === scenes.length - 1 ? frames : firstFrame(start + duration, fps);
      return { frame, start, count: end - frame };
    }),
  };
}

// Validate the proposed cut with the same launch, campaign and overlap rules as a
// normal build. This projection has resolved times, so it needs no music grid.
// Keep the original annotations on the returned storyboard for the actual build.
function checkCut(sb: Storyboard) {
  const stop = sb.music?.stop;
  const parsed = parseStoryboard({
    ...sb,
    music: sb.music && typeof stop === "object" && typeof stop.at === "object" ? { ...sb.music, stop: undefined } : sb.music,
    scenes: sb.scenes.map(({ span: _span, beats, ...scene }) => ({
      ...scene, beats: beats.map(({ on: _on, ...beat }) => beat),
    })),
  });
  return parsed.ok ? [] : parsed.issues;
}

function project(sb: Storyboard, request: RevisionRequest): RevisionPlan {
  const storyboard = structuredClone(sb);
  const { fps, campaign } = sb.format;
  const before = clock(sb);
  const ids = new Map(sb.scenes.map((s, i) => [s.id, i]));
  const conflicts: string[] = [];
  const ranges: RevisionRange[] = [];
  const changes: RevisionPlan["changes"] = [];
  const deltas = new Map<string, number>();
  const touched = new Set<string>();

  for (const e of request.edits) {
    const i = ids.get(e.scene);
    if (i === undefined) {
      conflicts.push("Unknown edit scene " + e.scene);
      continue;
    }
    const sc = storyboard.scenes[i];
    touched.add(sc.id);
    const start = before.scenes[i].start;
    if (e.at !== undefined && (e.at < start || e.at >= start + sc.duration - 1e-9))
      conflicts.push("The note at " + e.at + "s is outside " + sc.id + " in the original cut.");
    if ("frames" in e) {
      if (sc.span) conflicts.push("Cannot change the beat-based duration of " + sc.id + " in frames.");
      deltas.set(sc.id, e.frames);
    } else {
      for (const [key, value] of Object.entries(e.text)) {
        if (!Object.hasOwn(sc.text, key)) conflicts.push("Unknown copy key " + sc.id + "." + key);
        else if (sc.text[key] === value) conflicts.push("Copy already matches " + sc.id + "." + key);
        else sc.text[key] = value;
      }
    }
  }

  // sceneTimings has a 0.0001s clock. Round the cumulative offset down so a
  // two-frame shift at 30 fps does not become 0.0667s and land one frame late.
  // Differencing offsets keeps a balanced edit's running time unchanged.
  const units = (frames: number) => Math.floor(frames * 10000 / fps);
  let balance = 0;
  for (const sc of storyboard.scenes) {
    const delta = deltas.get(sc.id) ?? 0;
    sc.duration += (units(balance + delta) - units(balance)) / 10000;
    balance += delta;
    if (!(sc.duration > 0 && sc.duration <= 60))
      conflicts.push(sc.id + " must retain a positive duration of at most 60s.");
  }
  const after = clock(storyboard);
  if (balance || after.frames !== before.frames)
    conflicts.push("Fixed runtime is " + before.frames + " frames. Proposed runtime is " + after.frames + " frames.");

  for (const l of request.locks) {
    const i = ids.get(l.scene);
    if (i === undefined) {
      conflicts.push("Unknown protected scene " + l.scene);
      continue;
    }
    const a = before.scenes[i], b = after.scenes[i];
    const from = l.from ?? 0, to = l.to ?? a.count;
    if (from >= to || to > a.count) {
      conflicts.push(l.scene + " " + l.kind + " range must fit its original " + a.count + " frames.");
      continue;
    }
    ranges.push({ kind: l.kind, scene: l.scene, before: a.frame + from, after: b.frame + from, count: to - from });
    if (l.kind === "timing" && (a.frame !== b.frame || a.count !== b.count))
      conflicts.push("Locked timing of " + l.scene + " would change.");
    if (l.kind === "copy" && request.edits.some(e => e.scene === l.scene && "text" in e))
      conflicts.push("Locked copy in " + l.scene + " would change.");
    if ((l.kind === "picture" || l.kind === "audio") && to > b.count)
      conflicts.push("The trim removes protected " + l.kind + " frames in " + l.scene + ".");
  }

  let shift = 0;
  for (const [i, sc] of storyboard.scenes.entries()) {
    const a = before.scenes[i], b = after.scenes[i];
    const delta = deltas.get(sc.id) ?? 0;
    if (b.count < 1 || b.frame < 0 || b.frame + b.count > after.frames)
      conflicts.push(sc.id + " must have visible frames within the cut.");
    else if (b.frame !== a.frame + shift || b.count !== a.count + delta)
      conflicts.push("Subframe rounding would change the requested frame boundaries in " + sc.id + ".");
    shift += delta;
    const moved = a.frame !== b.frame;
    const stop = storyboard.music?.stop;
    if ((moved && (sc.span || sc.beats.some(beat => beat.on))) || ((moved || delta) &&
        typeof stop === "object" && stop.scene === sc.id && typeof stop.at === "object"))
      conflicts.push("Retiming " + sc.id + " would require resolving its music grid again.");
    if (typeof stop === "object" && stop.scene === sc.id && typeof stop.at === "number" && stop.at > sc.duration)
      conflicts.push("The trim leaves music.stop outside " + sc.id + ".");
    if (moved || delta) {
      touched.add(sc.id);
      for (const beat of sc.beats) {
        if (firstFrame(b.start + beat.at, fps) >= b.frame + b.count && firstFrame(a.start + beat.at, fps) < a.frame + a.count)
          conflicts.push(sc.id + " loses the visible frame for beat " + beat.id + ".");
      }
      for (const point of campaign?.reviews ?? []) {
        if (point.scene === sc.id && point.at < sc.duration && firstFrame(b.start + point.at, fps) >= b.frame + b.count)
          conflicts.push(sc.id + " loses the campaign review frame at " + point.at + "s.");
      }
    }
  }
  if (storyboard.scenes.every(s => s.duration > 0 && s.duration <= 60)) conflicts.push(...checkCut(storyboard));

  for (const [i, sc] of storyboard.scenes.entries()) {
    const a = before.scenes[i], b = after.scenes[i];
    const dependencies: string[] = [];
    for (const j of [i - 1, i + 1]) {
      const neighbor = storyboard.scenes[j];
      if (!neighbor || !(touched.has(sc.id) || touched.has(neighbor.id))) continue;
      const outgoing = storyboard.scenes[Math.min(i, j)];
      dependencies.push("Check " + (outgoing.transition?.type ?? "cut") + " with " + neighbor.id + ".");
    }
    if (!touched.has(sc.id) && !dependencies.length) continue;
    const copyKeys = Object.keys(sc.text).filter(k => sc.text[k] !== sb.scenes[i].text[k]);
    if (copyKeys.length) dependencies.push("Recheck typography, line breaks and reading time.");
    if (a.frame !== b.frame || a.count !== b.count) {
      dependencies.push("Recheck motion, shared assets and any sound cues against the new timing.");
      for (const beat of sc.beats)
        dependencies.push("Check " + beat.id + " at frame " + firstFrame(b.start + beat.at, fps) + ".");
      for (const point of campaign?.reviews ?? []) {
        if (point.scene === sc.id)
          dependencies.push("Campaign review at frame " + firstFrame(b.start + point.at, fps) + ".");
      }
    }
    changes.push({ scene: sc.id, before: a.frame, after: b.frame, framesBefore: a.count, framesAfter: b.count, copyKeys, dependencies });
  }
  return {
    ok: !conflicts.length, conflicts, alternatives: [], ranges, changes, fps,
    frames: before.frames, projectedFrames: after.frames, storyboard,
  };
}

/** Keep the total delivery length fixed. Offer only compensations that pass the
 * same checks as a real request and leave all protected ranges intact. */
export function planRevision(sb: Storyboard, request: RevisionRequest): RevisionPlan {
  const parsed = revisionSchema.parse(request);
  const result = project(sb, parsed);
  const balance = parsed.edits.reduce((n, e) => n + ("frames" in e ? e.frames : 0), 0);
  if (!result.ok && balance) {
    for (const { id } of sb.scenes) {
      if (parsed.edits.some(e => "frames" in e && e.scene === id)) continue;
      const trial = { ...parsed, edits: [...parsed.edits, { scene: id, frames: -balance }] };
      if (revisionSchema.safeParse(trial).success && project(sb, trial).ok) {
        result.alternatives.push((balance > 0 ? "Trim " : "Extend ") + id + " by " + Math.abs(balance) + " frames.");
        if (result.alternatives.length === 3) break;
      }
    }
    if (!result.alternatives.length) {
      result.alternatives.push("Keep the original " + result.frames + " frames and omit the duration changes.");
      if (result.projectedFrames > 0 && result.projectedFrames !== result.frames)
        result.alternatives.push("Request a separate " + result.projectedFrames + "-frame cut and review its timing independently.");
    }
  }
  return result;
}
