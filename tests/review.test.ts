import { describe, expect, it } from "vitest";
import { reviewFrames, type Review } from "../src/cli/lib/review.js";
import { ffmpeg, selectFrames } from "../src/cli/lib/ffmpeg.js";
import { releaseIssues } from "../src/cli/commands/release.js";
import { captions, cueSheet, mixGraph } from "../src/cli/commands/mix.js";
import type { IterationRecord } from "../src/cli/lib/store.js";
import { directionSchema, resolveDirection } from "../src/themes/direction.js";

describe("creative evidence", () => {
  it("compacts contiguous frame runs and keeps individual frame boundaries", () => {
    expect(selectFrames([])).toBe("0");
    expect(selectFrames([0])).toBe("eq(n,0)");
    expect(selectFrames([8, 0, 1, 2, 1])).toBe("(between(n,0,2)+eq(n,8))");
    expect(selectFrames(Array.from({ length: 1800 }, (_, i) => i))).toBe("between(n,0,1799)");
    for (const n of [-1, 1.5, NaN, Infinity]) expect(() => selectFrames([n])).toThrow("frame");
  });

  it.runIf(process.env.CT_SLOW === "1")("extracts every timestamp past FFmpeg's expression depth limit", async () => {
    const alerts = Array.from({ length: 128 }, (_, i) => (5 * i + 2) / 60);
    const frames = reviewFrames([], 60, 660, alerts).map(f => f.n);
    const result = await ffmpeg([
      "-v", "error", "-f", "lavfi", "-i", "color=size=16x16:rate=60:duration=11",
      "-vf", "select='" + selectFrames(frames) + "'", "-fps_mode", "passthrough", "-threads:v", "1", "-f", "framecrc", "-",
    ]);
    expect(result.code, result.stderr.slice(0, 120)).toBe(0);
    const rows = result.stdout.split("\n").filter(line => /^\s*0,/.test(line));
    expect(rows.map(line => Number(line.split(",")[2]))).toEqual(frames);
  });

  it("samples both sides of the actual cut frame, overlap midpoint, alerts and boundaries", () => {
    const points = reviewFrames([
      { scene: "one", start: 0, duration: 1.002, beats: { land: 0.1 } },
      { scene: "two", start: 1.002, duration: 2 },
      { scene: "three", start: 2, duration: 2 },
    ], 30, 120, [0, 3.9]);
    const ns = points.map(p => p.n);
    expect(points.some(p => p.label.includes("one.land"))).toBe(true);
    expect(ns).toEqual([...new Set(ns)].sort((a,b) => a - b));
    expect(ns).toEqual(expect.arrayContaining([0, 30, 31, 32, 59, 60, 76, 90, 91, 116, 117, 118, 119]));
    expect(ns.every(n => n >= 0 && n < 120)).toBe(true);
  });

  it("requires sources for verified claims and resolves direction guidance", () => {
    const proposal = { profile: "material", reason: "Reveal", hook: "Light", action: "Rotate", payoff: "Logo" };
    expect(resolveDirection(directionSchema.parse(proposal)).camera).toContain("Orbit");
    expect(directionSchema.safeParse({ ...proposal, claims: [{ text: "10x", kind: "verified" }] }).success).toBe(false);
    expect(directionSchema.safeParse({ ...proposal, profile: "unknown" }).success).toBe(false);
  });

  it("ducks music under speech, preserves cue timing and escapes caption text", () => {
    const sheet = cueSheet.parse({ duration: 5, cues: [
      { role: "music", src: "assets/bed.wav", at: 0, duration: 5 },
      { role: "voice", src: "assets/vo.wav", at: 1.5, duration: 2, caption: "A & B" },
    ] });
    expect(mixGraph(sheet)).toContain("sidechaincompress");
    expect(mixGraph(sheet)).toContain("adelay=72000S");
    expect(captions(sheet)).toContain("00:00:01.500 --> 00:00:03.500\nA &amp; B");
    expect(cueSheet.safeParse({ ...sheet, duration: 1 }).success).toBe(false);
    expect(cueSheet.safeParse({ ...sheet, cues: [{ ...sheet.cues[0], src: "assets/../file.wav" }] }).success).toBe(false);
  });
});

describe("local release", () => {
  const review: Review = { hash: "src", digest: "mp4", editorial: "brief", video: "render.mp4", audio: { present: false } };
  const record: IterationRecord = {
    n: 1, hash: "src", createdAt: "",
    gate: { deep: true, ok: true, errors: 0, warnings: 0, at: "" },
    scores: { intent: 5, composition: 5, typography: 4, temporal: 4, craft: 4 },
    render: { file: "film.mp4", draft: false, digest: "mp4", at: "" },
    review: { playback: "muted", digest: "mp4", editorial: "brief" },
  };
  it("accepts a reviewed silent film and requires audio playback when sound is present", () => {
    expect(releaseIssues(record, review)).toEqual([]);
    const audio = { ...review, audio: { present: true as const, lufs: "-16", truePeakDb: "-2" } };
    expect(releaseIssues(record, audio)).toHaveLength(1);
    expect(releaseIssues({ ...record, review: { ...record.review!, playback: "full" } }, audio)).toEqual([]);
  });
  it("rejects draft, unreviewed, stale, sampled, unverified and below-bar evidence", () => {
    for (const patch of [
      { render: { ...record.render!, draft: true } },
      { review: undefined },
      { review: { ...record.review!, playback: "sampled" as const } },
      { review: { ...record.review!, editorial: "old" } },
      { render: { ...record.render!, digest: "other" } },
      { gate: { ...record.gate!, deep: false } },
      { scores: { ...record.scores, typography: 3 } },
    ]) expect(releaseIssues({ ...record, ...patch }, review).length).toBeGreaterThan(0);
    expect(releaseIssues(record, undefined).length).toBeGreaterThan(0);
  });
  it("requires warning rationale", () => {
    const warned = { ...record, gate: { ...record.gate!, warnings: 1 } };
    expect(releaseIssues(warned, review)).toHaveLength(1);
    expect(releaseIssues(warned, review, "Intentional CTA hold")).toEqual([]);
  });
});
