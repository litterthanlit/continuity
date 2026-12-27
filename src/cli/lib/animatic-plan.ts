import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { projectDir } from "../../paths.js";
import { paintOrder, plane } from "../../spec/board.js";
import { campaignSchema } from "../../spec/campaign.js";
import { firstFrame, musicStop, sceneTimings, type Storyboard } from "../../spec/storyboard.js";
import { cueSheet } from "../commands/mix.js";
import type { BoardArtifact } from "./board-artifact.js";

export type Cue = { frame: number; end?: number; label: string };
export type Shot = {
  id: string;
  scene: string;
  from: number;
  to: number;
  source: "built" | "planned" | "rough" | "missing";
  intent: string;
  camera?: string;
  transition: string;
  poses: number[];
  movement?: string;
  poseLabels?: string[];
  beats: Cue[];
  cues: Cue[];
};

// The browser draft supports root transitions. Handoffs that require production
// geometry keep their original overlap, without pretending to match two objects.
export function draftStoryboard(input: Storyboard, warnings: string[]) {
  const sb = structuredClone(input);
  for (const scene of sb.scenes) {
    const t = scene.transition;
    if (!t) continue;
    if (t.type === "match" || t.type === "morph" || t.type === "portal") {
      const type = t.type === "match" ? "cut" : "crossfade";
      warnings.push(scene.id + " · previewing " + t.type + " as a " + type + ". Check the actual handoff in a pilot.");
      scene.transition = { type, duration: type === "cut" ? 0 : t.duration };
    } else if (t.layers) warnings.push(scene.id + " · previewing the plane move without individual layer timing.");
  }
  return sb;
}

/** Carry only cue labels and windows. A silent preview never mixes or exports audio files. */
function soundWindows(a: BoardArtifact, warnings: string[]) {
  const {
    storyboard,
    seconds,
    music,
    board: { frames, fps },
  } = a.view;
  const dir = projectDir(a.slug);
  const frame = (t: number) => firstFrame(t, fps);
  const cues: Cue[] = [];
  if (storyboard.music && !music) warnings.push("Missing guide track. Verify the timing against the original audio.");
  if (music) {
    const stop = musicStop(storyboard, music.grid);
    const start = frame(music.grid.span[0]);
    const end = frame(stop && "at" in stop ? stop.at : music.grid.span[1]);
    if (start > 0) cues.push({ frame: 0, end: start - 1, label: "Before guide" });
    if (end < frames) cues.push({ frame: end, end: frames - 1, label: "After guide" });
    if (!stop && Math.abs(end - frames) > 1) warnings.push("Guide length differs from the edit. Recheck the end and sync.");
  }

  const name =
    seconds === undefined
      ? "sound.json"
      : campaignSchema.parse(JSON.parse(readFileSync(join(dir, "campaign.json"), "utf8"))).cuts.find((c) => c.seconds === seconds)?.sound;
  if (!name) return cues;
  const path = join(dir, name);
  if (!existsSync(path) && seconds === undefined) return cues;
  try {
    let current = dir;
    for (const part of name.split("/")) {
      current = join(current, part);
      if (lstatSync(current).isSymbolicLink()) throw Error();
    }
    const sheet = cueSheet.parse(JSON.parse(readFileSync(path, "utf8")));
    if (frame(sheet.duration) !== frames) warnings.push("Cue sheet and edit durations differ. Recheck sync after retiming.");
    if (sheet.cues.some((c) => !existsSync(join(dir, c.src))))
      warnings.push("Some cue media is missing. These marks describe the planned sound only.");
    for (const c of sheet.cues) {
      const start = frame(c.at);
      const end = Math.max(start, frame(c.at + c.duration) - 1);
      cues.push({ frame: start, end, label: c.role + (c.caption ? " · " + c.caption : "") });
    }
  } catch {
    warnings.push("Cue sheet missing or invalid. Review sound separately.");
  }
  return cues;
}

export function animaticPlan(a: BoardArtifact, { drawn = false }: { drawn?: boolean } = {}) {
  const {
    storyboard,
    board: { frames, fps, aspect },
  } = a.view;
  const timing = sceneTimings(storyboard);
  const warnings: string[] = [];
  if (drawn) {
    const missing = a.panels.filter((p) => p.status !== "drawn" || !p.poses.length);
    if (missing.length) throw Error("--drawn needs a drawing for each panel. Add poses for " + missing.map((p) => p.id).join(", "));
    warnings.push("Drawing study only. Timing review still uses the regular animatic.");
  }
  const draft = draftStoryboard(storyboard, warnings);
  const cues = soundWindows(a, warnings);
  const shots: Shot[] = a.panels.map((p, index) => {
    if (p.from > p.to) throw Error(p.id + " has no visible frame at this frame rate");
    const i = draft.scenes.findIndex((s) => s.id === p.scene);
    const scene = draft.scenes[i];
    const start = timing.scenes[i].start;
    const source = !drawn && existsSync(join(projectDir(a.slug), "scenes", p.scene + ".tsx"))
      ? "built"
      : p.status === "rough"
        ? "rough"
        : p.poses.length
          ? "planned"
          : "missing";
    if (source === "missing") warnings.push(p.id + " · missing picture. A placeholder preserves its duration.");
    if (source === "rough") warnings.push(p.id + " · holding rough positions.");
    const next = a.panels[index + 1];
    const transition = !next ? "end" : next.scene === p.scene ? "cut" : (scene.transition?.type ?? "cut");
    const beats = scene.beats
      .map((b) => ({ frame: firstFrame(start + b.at, fps), label: b.id + (b.note ? " · " + b.note : "") }))
      .filter((b) => b.frame >= p.from && b.frame <= p.to);
    return {
      id: p.id,
      scene: p.scene,
      from: p.from,
      to: p.to,
      source,
      intent: scene.intent,
      transition,
      camera: p.camera?.move,
      beats,
      poses: p.poses.map((f) => f.frame),
      movement: createHash("sha256").update(JSON.stringify(p.poses.map((pose) => [
        pose.focus ?? p.focus,
        paintOrder(pose).map(([id, it]) => [id, it.box, it.bend, plane(it)]),
      ]))).digest("hex"),
      poseLabels: p.poses.map(({ items, focus: target }, j) => {
        const id = target ?? p.focus;
        const focus = id && Object.hasOwn(items, id) ? items[id].copy ?? target : undefined;
        const copy = focus || Object.values(items).find((it) => it.copy && ["headline", "title", "stat"].includes(it.role ?? ""))?.copy;
        return copy || "Pose " + (j + 1);
      }),
      cues: [
        ...p.sound.map((c) => ({ frame: c.frame, label: c.cue })),
        ...cues.filter((c) => c.frame <= p.to && (c.end ?? c.frame) >= p.from),
      ],
    };
  });
  if (shots.some((s) => s.source === "planned"))
    warnings.push("Planned motion interpolates the drawn poses. Camera notes are direction for production.");
  if (cues.some((c) => shots.some((s) => s.from > c.frame && s.from <= (c.end ?? c.frame))))
    warnings.push("Fixed audio cues span a join. Check their accents after any retime, even at the same total length.");
  return {
    version: 1,
    ...(drawn ? { study: "drawn" as const } : {}),
    boardDigest: a.digest,
    title: storyboard.title,
    seconds: a.view.seconds ?? null,
    frames,
    fps,
    aspect,
    silent: true,
    shots,
    warnings,
  };
}

export type AnimaticPlan = ReturnType<typeof animaticPlan>;
