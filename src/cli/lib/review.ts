import { firstFrame, type launchPlan } from "../../spec/storyboard.js";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { join } from "node:path";
import { projectDir } from "../../paths.js";
import { ffmpeg, run } from "./ffmpeg.js";

export function digest(file: string) {
  const hash = createHash("sha256");
  const buffer = Buffer.allocUnsafe(256 * 1024);
  const fd = openSync(file, "r");
  try {
    for (;;) {
      const n = readSync(fd, buffer);
      if (!n) return hash.digest("hex");
      hash.update(buffer.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
}

// Markdown changes don't invalidate expensive renders but do invalidate editorial approval.
export function editorialHash(slug: string) {
  return ["brief.md", "treatment.md"].map(name => {
    const file = join(projectDir(slug), name);
    return existsSync(file) ? digest(file) : "-";
  }).join("/");
}

export type Playback = "sampled" | "muted" | "full";
export interface Review {
  hash: string;
  editorial: string;
  video: string;
  digest: string;
  audio: Awaited<ReturnType<typeof measureAudio>>;
}

export function validReview(slug: string, dir: string, hash: string) {
  const path = join(dir, "review.json");
  if (!existsSync(path)) return;
  const r = JSON.parse(readFileSync(path, "utf8")) as Review;
  if (!["render.mp4", "render-draft.mp4"].includes(r.video)) return;
  const file = join(dir, r.video);
  if (r.hash === hash && r.editorial === editorialHash(slug) && existsSync(file) && digest(file) === r.digest) return r;
}

export async function measureAudio(file: string) {
  const p = await run(process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=index", "-of", "csv=p=0", file]);
  if (p.code) throw new Error(p.stderr);
  if (!p.stdout.trim()) return { present: false } as const;
  const result = await ffmpeg(["-hide_banner", "-nostats", "-i", file, "-map", "0:a:0", "-af", "loudnorm=print_format=json", "-f", "null", "-"]);
  const match = result.stderr.match(/\{\s*"input_i"[^}]+\}/);
  if (result.code || !match) throw new Error("Cannot measure audio: " + result.stderr.slice(-500));
  const stats = JSON.parse(match[0]);
  return { present: true, lufs: String(stats.input_i), truePeakDb: String(stats.input_tp) } as const;
}

interface Shot { scene: string; start: number; duration: number; beats?: Record<string, number> }
export function reviewFrames(scenes: Shot[], fps: number, count: number, alerts: number[], launch?: ReturnType<typeof launchPlan>) {
  const frames = new Map<number, Set<string>>();
  function add(frame: number, label: string) {
    const n = Math.min(count - 1, Math.max(0, frame));
    if (!frames.has(n)) frames.set(n, new Set());
    frames.get(n)!.add(label);
  }
  add(0, "open");
  add(count - 1, "end");
  for (const [i, s] of scenes.entries()) {
    const start = firstFrame(s.start, fps);
    const prev = scenes[i - 1];
    if (prev) {
      const end = firstFrame(prev.start + prev.duration, fps);
      for (const n of [start - 1, start, start + 1, Math.round((start + end) / 2), end - 1, end]) add(n, "→ " + s.scene);
    }
    for (const [id, at] of Object.entries(s.beats ?? {})) {
      add(Math.round((s.start + Math.min(at + 0.35, s.duration - 1 / fps)) * fps), s.scene + "." + id);
    }
    for (const t of [0.2, 0.5, 0.85]) add(Math.floor((s.start + s.duration * t) * fps), s.scene);
  }
  // Ordinary beat samples show the settled pose. Include the actual change, too:
  // a transition can still hide the detail when the director expects it to read.
  for (const beat of launch?.beats ?? []) {
    const n = firstFrame(beat.at, fps);
    if (n > 0) add(n - 1, "before " + beat.launch);
    add(n, "planned " + beat.launch);
    if (n + 1 < count) add(n + 1, "after " + beat.launch);
  }
  for (const time of alerts) for (const delta of [-1, 0, 1]) add(Math.round(time * fps) + delta, "inspect");
  return [...frames].sort(([a], [b]) => a - b).map(([n, labels]) => ({ n, time: n / fps, label: [...labels].join(" · ") }));
}
