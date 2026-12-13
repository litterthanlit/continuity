import { z } from "zod";
import type { Finding } from "../../spec/findings.js";
import type { Review } from "./review.js";
import type { EnergyCurve } from "./energy.js";

const score = z.number().int().min(1).max(5);
const line = z.string().trim().min(1).max(800);
export const recallSchema = z.object({ product: line, action: line, result: line }).strict();
export const assessmentSchema = z.object({
  scores: z.object({ intent: score, composition: score, typography: score, temporal: score, craft: score }).strict(),
  sound: line.nullable(),
  observations: z.array(z.object({
    time: z.number().nonnegative(), evidence: line, fix: line.nullable(),
    // Positive extends the hold, negative trims it. No arbitrary source patches.
    seconds: z.number().min(-0.75).max(0.75),
  }).strict()).min(2).max(6),
}).strict();

export interface Creative {
  model: string;
  muted: z.infer<typeof recallSchema>;
  assessment: z.infer<typeof assessmentSchema>;
}

type Shot = { scene: string; start: number; duration: number };
export function inspectShots(shots: Shot[], curve: EnergyCurve, pcm?: Float32Array) {
  return shots.map(({ scene, start, duration }) => {
    const end = start + duration;
    let motionAt = start, peak = 0;
    for (const [t, value] of curve.points) {
      if (t >= start && t < end && value > peak) { motionAt = t; peak = value; }
    }
    const picture = { scene, start, end, motionAt: peak ? motionAt : null, peakChange: +peak.toFixed(2) };
    if (!pcm) return { ...picture, sound: null };
    // Mono at 16 kHz. Compare peaks in 50 ms windows, without assuming
    // the loudest musical accent must coincide with the biggest visual change.
    let loudest = 0, at = start;
    const stop = Math.min(pcm.length, Math.round(end * 16000));
    for (let i = Math.round(start * 16000); i < stop; i += 800) {
      const limit = Math.min(stop, i + 800);
      let energy = 0;
      for (let j = i; j < limit; j++) energy += pcm[j] ** 2;
      const rms = Math.sqrt(energy / (limit - i));
      if (rms > loudest) { loudest = rms; at = i / 16000; }
    }
    return { ...picture, sound: { at: loudest ? at : null, peakRmsDb: loudest ? +(20 * Math.log10(loudest)).toFixed(1) : null } };
  });
}

export type Edit = { kind: "volume"; value: number } | { kind: "duration"; scene: string; seconds: number };
export interface Assessment {
  audio: Review["audio"];
  issues: Finding[];
  creative?: Creative;
  edit?: Edit;
}

export function assess(audio: Review["audio"], findings: Finding[], shots: Shot[], volume?: number, creative?: Creative): Assessment {
  const issues = findings.filter(f => f.severity !== "info");
  let edit: Edit | undefined;
  if (audio.present) {
    const level = Number(audio.lufs), peak = Number(audio.truePeakDb);
    if (!Number.isFinite(level) || !Number.isFinite(peak)) {
      issues.push({ source: "critic", rule: "silent-track", severity: "warning", message: "Audio stream has no measurable programme. Check the mix." });
    } else if (level < -20 || level > -12 || peak > -1) {
      issues.push({ source: "critic", rule: "mix-level", severity: "warning",
        message: `Measured ${level} LUFS, ${peak} dBTP. Check against the launch mix target of −16 LUFS with peak headroom.` });
      if (volume) {
        const value = Math.min(1, volume * 10 ** (Math.min(-16 - level, -1.5 - peak) / 20));
        if (value >= 0.001 && Math.abs(value - volume) > 0.001) edit = { kind: "volume", value: +value.toFixed(4) };
      }
    }
  } else if (volume) {
    issues.push({ source: "critic", rule: "missing-track", severity: "error", message: "The planned soundtrack is absent." });
  }
  // A music edit changes sync downstream. Leave those timing changes to the director.
  if (!edit && !audio.present && volume === undefined) {
    const short = issues.find(f => f.rule === "frame-read-time" && f.scene);
    const note = creative?.assessment.observations.find(o => o.fix && Math.abs(o.seconds) >= 0.1);
    const scene = short?.scene ?? (note && shots.find(s => note.time >= s.start && note.time < s.start + s.duration)?.scene);
    if (scene) edit = { kind: "duration", scene, seconds: short ? 0.5 : note!.seconds };
  }
  return { audio, issues, creative, edit };
}

// Reject ties and regressions, including a new failure on a different element.
export function improves(prev: Assessment, next: Assessment) {
  if (prev.audio.present !== next.audio.present || next.issues.some(f => f.severity === "error")) return false;
  const key = (f: Finding) => JSON.stringify([f.rule, f.scene, f.element, f.data?.other, f.severity]);
  const remaining = prev.issues.map(key);
  for (const f of next.issues) {
    const i = remaining.indexOf(key(f));
    if (i < 0) return false;
    remaining.splice(i, 1);
  }
  if (prev.creative?.model !== next.creative?.model) return false;
  let better = remaining.length > 0;
  if (prev.creative && next.creative) {
    // A gain in polish cannot compensate for losing the muted takeaway.
    for (const field of ["product", "action", "result"] as const) {
      if (next.creative.muted[field].toLowerCase() === "unclear" &&
          prev.creative.muted[field].toLowerCase() !== "unclear") return false;
    }
    const before = prev.creative.assessment.scores;
    for (const axis of Object.keys(before) as (keyof typeof before)[]) {
      const delta = next.creative.assessment.scores[axis] - before[axis];
      if (delta < 0) return false;
      if (delta > 0) better = true;
    }
  }
  return better;
}
