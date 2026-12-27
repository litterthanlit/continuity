import type { BuildResult } from "../../build/build.js";
import type { Finding } from "../../spec/findings.js";
import { ffmpeg } from "./ffmpeg.js";
import { fmtTime } from "./times.js";

export interface EnergyCurve {
  fps: number;
  /** [time, energy] per frame; energy = mean luminance of the frame difference (0–255), downscaled. */
  points: Array<[number, number]>;
  baseline: number;
  /** Centre of a compact, high-contrast frame difference at the analysis scale. */
  centres?: Array<[number, number] | undefined>;
}

/** [time, YAVG] pairs from ffmpeg's `metadata=print` output. */
export function parseEnergy(text: string): Array<[number, number]> {
  return parseDifference(text).points;
}

export function parseDifference(text: string) {
  const points: Array<[number, number]> = [];
  const centres: NonNullable<EnergyCurve["centres"]> = [];
  let t = 0;
  let box: Record<string, number> = {};
  for (const line of text.split("\n")) {
    const m = /pts_time:([\d.]+)/.exec(line);
    if (m) {
      t = Number(m[1]);
      box = {};
    }
    const edge = /^lavfi\.bbox\.(x1|y1|w|h)=(\d+)/.exec(line);
    if (edge) box[edge[1]] = Number(edge[2]);
    // ffmpeg prints near-zero energy in scientific notation (6.94444e-05): keep the exponent.
    const y = /YAVG=([\d.]+(?:e[-+]?\d+)?)/i.exec(line);
    if (!y) continue;
    points.push([t, Number(y[1])]);
    // At 320px wide, single pixels are unreliable. Widely scattered
    // differences (e.g. film grain) cannot locate one subject.
    const { x1, y1, w, h } = box;
    centres.push(Number.isFinite(x1 + y1) && w >= 3 && h >= 3 && w <= 64 && h <= 64
      ? [x1 + w / 2, y1 + h / 2] : undefined);
  }
  return { points, centres };
}

/** Frame-to-frame change across the encoded video — the edit's motion "cardiogram". */
export async function energyCurve(file: string): Promise<EnergyCurve> {
  const r = await ffmpeg([
    "-v", "error", "-i", file, "-an",
    "-vf", "scale=320:-2,tblend=all_mode=difference,metadata=mode=delete,bbox=min_val=32,signalstats,metadata=print:file=-",
    "-f", "null", "-",
  ]);
  const { points, centres } = parseDifference(r.stdout);
  if (r.code || !points.length) throw new Error("No usable motion data: " + r.stderr.slice(-500));
  const sorted = points.map((p) => p[1]).sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
  const fps = points.length > 1 ? Math.round(1 / (points[1][0] - points[0][0])) : 30;
  return { fps, points, centres, baseline };
}

export interface EnergyAnalysis {
  deadZones: Array<[number, number]>;
  localMotion: Array<[number, number]>;
  spikes: number[];
  findings: Finding[];
  stats: { mean: number; peak: number; activeShare: number };
}

/** A small light or pointer can travel across a held title with almost no
 * effect on mean luminance. Require sustained travel through intermediate
 * positions. A single cut, blinking caret or two alternating positions
 * cannot establish a path. Allow held frames from lower-rate sources. */
function movingRegions({ points, fps, centres }: EnergyCurve, still: number, cuts: number[]) {
  const active = new Set<number>();
  const span = Math.max(4, Math.round(fps * 0.4));
  if (!centres) return active;
  for (let i = 0; i + span < points.length; i++) {
    const a = centres[i], b = centres[i + span];
    if (!a || !b) continue;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const travel = Math.hypot(dx, dy);
    if (travel < 6 || cuts.some(c => c >= points[i][0] && c <= points[i + span][0])) continue;
    let support = 0, middle = false;
    for (let j = 0; j <= span; j++) {
      if (points[i + j][1] > still) {
        support = 0;
        break;
      }
      const p = centres[i + j];
      if (!p) continue;
      const t = j / span;
      if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) > Math.max(2, travel * 0.2)) continue;
      support++;
      const fraction = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (travel * travel);
      if (fraction >= 0.25 && fraction <= 0.75) middle = true;
    }
    if (middle && support >= (span + 1) / 2) for (let j = i; j <= i + span; j++) active.add(j);
  }
  return active;
}

/**
 * Dead zones: long stretches with no visible change. Spikes: single-frame jolts
 * that aren't scene cuts — flicker, pops, or a hard jump in an animation.
 */
export function analyzeEnergy(curve: EnergyCurve, build: BuildResult): EnergyAnalysis {
  const tl = build.timeline!;
  const findings: Finding[] = [];
  const still = Math.max(0.12, curve.baseline * 1.8);
  const cuts = tl.scenes.slice(1).map((s) => s.start);
  const travel = movingRegions(curve, still, cuts);
  const localMotion: Array<[number, number]> = [];
  const deadZones: Array<[number, number]> = [];
  let runStart: number | null = null;
  for (const [i, [t, e]] of curve.points.entries()) {
    if (travel.has(i)) {
      if (!travel.has(i - 1)) localMotion.push([t, t]);
      localMotion.at(-1)![1] = t;
    }
    if (e <= still && !travel.has(i)) {
      if (runStart === null) runStart = t;
    } else if (runStart !== null) {
      if (t - runStart >= 1.8) deadZones.push([runStart, t]);
      runStart = null;
    }
  }
  const end = curve.points[curve.points.length - 1]?.[0] ?? 0;
  if (runStart !== null && end - runStart >= 1.8) deadZones.push([runStart, end]);

  const starts = tl.scenes.flatMap((s) => s.tweens.map((t) => s.start + t.start));
  // Transitions also land hard on purpose (a punch-cut flash dies in two frames).
  const ends = tl.scenes.flatMap((s) => s.tweens.filter((t) => t.kind === "transition").map((t) => s.start + t.start + t.duration));
  const vals = curve.points.map((p) => p[1]);
  const median = [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)] ?? 0;
  const spikes: number[] = [];
  for (let i = 1; i < curve.points.length - 1; i++) {
    const [t, e] = curve.points[i];
    const neighbours = (curve.points[i - 1][1] + curve.points[i + 1][1]) / 2;
    const isolated = e > Math.max(4, median * 8) && e > neighbours * 3;
    const explained = [...cuts, ...starts, ...ends].some((c) => Math.abs(c - t) < 1.5 / curve.fps);
    if (isolated && !explained) spikes.push(t);
  }

  // Adjacent peaks hide each other in the isolated-jolt detector. Check for
  // a brief excursion even at a cut, where one edge may be intentional.
  for (let i = 0; i < vals.length - 1; i++) {
    if (vals[i] < Math.max(12, median * 8)) continue;
    for (const span of [1, 2]) {
      const j = i + span;
      if (j >= vals.length) break;
      const low = Math.min(vals[i], vals[j]);
      const high = Math.max(vals[i], vals[j]);
      const outside = Math.max(vals[i - 1] ?? 0, vals[j + 1] ?? 0, span === 2 ? vals[i + 1] : 0);
      if (low < high * 0.75 || low <= outside * 3) continue;
      const time = curve.points[i][0];
      findings.push({
        source: "render", rule: "motion-flash", severity: "warning", time,
        message: `Possible ${span}-frame flash at ${fmtTime(time)} (paired changes in luminance)`,
        suggestion: "Inspect both edges in ct review and confirm any deliberate flash.",
        data: { end: curve.points[j][0], frames: span },
      });
      i = j;
      break;
    }
  }

  for (const [a, b] of deadZones) {
    // Holds at the very end (end card) are expected; inside the edit they are dead air.
    const atEnd = b >= end - 0.05;
    findings.push({
      source: "render",
      rule: "motion-dead-zone",
      severity: atEnd && b - a < 3 ? "info" : "warning",
      time: Math.round(a * 100) / 100,
      message: `no visible change for ${(b - a).toFixed(2)}s (${fmtTime(a)}–${fmtTime(b)})`,
      suggestion: "add ambient life (camera drift, bg/glow loop) or tighten the hold",
    });
  }
  for (const t of spikes) {
    findings.push({
      source: "render",
      rule: "motion-spike",
      severity: "warning",
      time: Math.round(t * 1000) / 1000,
      message: `single-frame jolt at ${fmtTime(t)} not explained by a cut or a tween start (flicker/pop?)`,
      suggestion: "inspect with `ct stills --at` around this time",
    });
  }
  const mean = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
  const peak = Math.max(0, ...vals);
  const activeShare = vals.filter((v, i) => v > still || travel.has(i)).length / Math.max(1, vals.length);
  return { deadZones, localMotion, spikes, findings, stats: { mean, peak, activeShare } };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** SVG/HTML chart: energy curve with scene bands, beats, cuts and dead zones. */
export function energyHtml(curve: EnergyCurve, an: EnergyAnalysis, build: BuildResult, title: string): string {
  const tl = build.timeline!;
  const W = 1536;
  const H = 360;
  const padL = 48;
  const padB = 56;
  const plotW = W - padL - 16;
  const plotH = H - padB - 20;
  const dur = tl.duration;
  const peak = Math.max(1, ...curve.points.map((p) => p[1]));
  const x = (t: number) => padL + (t / dur) * plotW;
  const y = (e: number) => 20 + plotH - (Math.sqrt(e) / Math.sqrt(peak)) * plotH;
  const path = curve.points.map(([t, e], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(e).toFixed(1)}`).join(" ");
  const area = `${path} L${x(curve.points[curve.points.length - 1]?.[0] ?? dur).toFixed(1)},${20 + plotH} L${padL},${20 + plotH} Z`;
  const bands = tl.scenes
    .map((s, i) => {
      const x0 = x(s.start);
      const x1 = x(Math.min(dur, s.start + s.duration));
      return `<rect x="${x0}" y="20" width="${x1 - x0}" height="${plotH}" fill="${i % 2 ? "#ffffff08" : "#ffffff03"}"/>` +
        `<text x="${x0 + 6}" y="${20 + plotH + 22}" fill="#968d86" font-size="13">${esc(s.scene)}</text>`;
    })
    .join("");
  const beats = tl.scenes
    .flatMap((s) => Object.entries(s.beats).map(([k, v]) => ({ k, t: s.start + v })))
    .map((b) => `<line x1="${x(b.t)}" x2="${x(b.t)}" y1="20" y2="${20 + plotH}" stroke="#507afd55" stroke-dasharray="3 4"/><text x="${x(b.t) + 3}" y="34" fill="#507afdaa" font-size="11">${esc(b.k)}</text>`)
    .join("");
  const dead = an.deadZones.map(([a, b]) => `<rect x="${x(a)}" y="20" width="${x(b) - x(a)}" height="${plotH}" fill="#ff756f22" stroke="#ff756f66"/>`).join("");
  const local = an.localMotion.map(([a, b]) => `<rect x="${x(a)}" y="${plotH + 16}" width="${x(b) - x(a)}" height="4" fill="#59d3bb"/>`).join("");
  const spikes = an.spikes.map((t) => `<circle cx="${x(t)}" cy="26" r="5" fill="#e19b1b"/>`).join("");
  const ticks = Array.from({ length: Math.floor(dur) + 1 }, (_, i) => `<text x="${x(i)}" y="${H - 8}" fill="#6b645f" font-size="11" text-anchor="middle">${i}s</text>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#0a0908;color:#f9f8f7;font-family:ui-monospace,monospace;padding:16px;width:${W}px}h1{font-size:15px;margin:0 0 4px}p{font-size:12px;color:#968d86;margin:0 0 10px}</style></head><body>
<h1>${esc(title)}</h1>
<p>motion energy (frame-to-frame change) · mean ${an.stats.mean.toFixed(2)} · active ${(an.stats.activeShare * 100).toFixed(0)}% of frames · green = local travel · red = dead zones · yellow = unexplained single-frame jolts · dashed = beats</p>
<svg width="${W}" height="${H}" font-family="ui-monospace,monospace">${bands}${dead}${beats}
<path d="${area}" fill="#507afd22"/><path d="${path}" fill="none" stroke="#f9f8f7" stroke-width="1.5"/>${local}${spikes}${ticks}</svg>
</body></html>`;
}
