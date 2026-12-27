import { isDeepStrictEqual } from "node:util";
import type { BuildResult } from "../../build/build.js";
import { formatCounter, resolveScene } from "../../motion/evaluate.js";
import type { RevisionRange } from "../../spec/revision.js";

// A copy lock covers the whole scene. The storyboard alone misses UI labels,
// unnamed text and the words or numbers that replace a placeholder at runtime.
function copyIn(build: BuildResult, scene: string) {
  const declared = build.storyboard?.scenes.find(s => s.id === scene)?.text;
  const motion = build.timeline?.scenes.find(s => s.scene === scene);
  if (!declared || !motion) return;
  const elements = build.elements.filter(e => e.scene === scene);
  const named = elements.filter(e => e.ownText || e.text).map(({ id, ownText, text }) => ({ id, ownText, text }));
  const unnamed = (build.unboundCopy ?? []).filter(e => e.scene === scene).map(e => e.text);

  // Compare phrases in playback order per target. Retiming a label is legal
  // under a copy lock, but swapping two phrases on the same label is not.
  const animated = new Map<string, unknown[]>();
  const bound = new Set(named.map(e => e.id));
  const values = new Set([...named.map(e => e.ownText), ...unnamed]);
  for (const t of resolveScene(motion, build.partsEstimate).sort((a, b) => a.start - b.start)) {
    if (!t.props.counter && !t.tape) continue;
    if (!elements.some(e => e.id === t.target)) return;
    const entries = animated.get(t.target) ?? [];
    if (t.props.counter) {
      const endpoints = t.props.counter.map(n => formatCounter(n, t.counter ?? { decimals: 0 }));
      for (const text of endpoints) values.add(text);
      entries.push({ endpoints, format: t.counter });
    }
    if (t.tape) {
      for (const text of t.tape) values.add(text);
      entries.push({ phrases: t.tape, keys: t.props.typed });
    }
    animated.set(t.target, entries);
    bound.add(t.target);
  }

  // A phrase may have its own storyboard key but share a target (m.retype).
  if (!bound.size && !unnamed.length) return;
  for (const [key, value] of Object.entries(declared)) {
    if (!bound.has(scene + "." + key) && !values.has(value)) return;
  }
  return { declared, named, unnamed, animated };
}

// Protect the schedule (including generated joins) independently of visual
// values such as distances, colours and easing. Resolve staggered parts with
// the build's split estimates so a new last word cannot extend a reveal.
function timingIn(build: BuildResult, id: string) {
  const motion = build.timeline?.scenes.find(s => s.scene === id);
  if (!motion) return;
  const { start, duration, beats, tweens, loops, bleed } = motion;
  const events = resolveScene(motion, build.partsEstimate).map(t => {
    const { split, stagger, measure } = tweens[t.source];
    const at = measure?.kind === "portal" ? measure.at : undefined;
    return [t.key, t.kind, Object.keys(t.props).sort(), t.start, t.duration, split, stagger, at];
  });
  return {
    fps: build.timeline?.fps, start, duration, beats, events, windows: bleed?.windows,
    cycles: loops.map(l => [l.target, l.prop, l.start, l.end, l.period, l.phase, l.blink]),
    footage: (build.footage ?? []).filter(f => f.scene === id),
  };
}

export function structuralCheck(range: RevisionRange, before: BuildResult, after: BuildResult) {
  const { kind, scene } = range;
  if (kind === "copy") {
    const a = copyIn(before, scene), b = copyIn(after, scene);
    const ok = a !== undefined && isDeepStrictEqual(a, b);
    return { kind, scene, ok, detail: ok ? "Declared, static and animated copy match." : "Missing, unbound or changed copy." };
  }
  if (kind !== "timing") throw Error("Media ranges require playback verification.");
  const a = timingIn(before, scene), b = timingIn(after, scene);
  const ok = a !== undefined && isDeepStrictEqual(a, b);
  return { kind, scene, ok, detail: ok ? "Placement, beats and motion timings match." : "Placement or motion timing differs." };
}
