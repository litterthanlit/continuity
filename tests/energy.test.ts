import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { BuildResult } from "../src/build/build.js";
import { analyzeEnergy, energyCurve, parseDifference } from "../src/cli/lib/energy.js";
import { ffmpeg } from "../src/cli/lib/ffmpeg.js";

const film = { timeline: { scenes: [{ start: 0, tweens: [] }] } } as unknown as BuildResult;

it.runIf(process.env.CT_SLOW === "1")("separates a tiny traveling light from a real freeze in the same encode", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ct-energy-"));
  try {
    const file = join(dir, "light.mp4");
    const result = await ffmpeg([
      "-v", "error", "-f", "lavfi", "-i",
      "color=black:s=320x180:r=30:d=5[bg];color=white:s=4x4:r=30:d=5[fg];[bg][fg]overlay=x='2*min(n,75)':y=40",
      "-c:v", "libx264", "-threads", "1", "-crf", "15", file,
    ]);
    expect(result.code, result.stderr).toBe(0);
    const curve = await energyCurve(file);
    expect(Math.max(...curve.points.map(p => p[1]))).toBeLessThan(0.12);
    const measured = analyzeEnergy(curve, film);
    expect(measured.deadZones).toHaveLength(1);
    expect(measured.deadZones[0][0]).toBeCloseTo(2.5, 1);
    expect(measured.localMotion).toHaveLength(1);
    expect(measured.stats.activeShare).toBeCloseTo(0.5, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);

it("uses the current frame's difference box only and ignores isolated pixels and scattered noise", () => {
  const lines = ["lavfi.bbox.x1=4\nlavfi.bbox.y1=5\nlavfi.bbox.w=8\nlavfi.bbox.h=4",
    "", "lavfi.bbox.x1=2\nlavfi.bbox.y1=3\nlavfi.bbox.w=1\nlavfi.bbox.h=1",
    "lavfi.bbox.x1=0\nlavfi.bbox.y1=2\nlavfi.bbox.w=300\nlavfi.bbox.h=171"];
  const data = lines.map((box, i) => "frame:" + i + " pts_time:" + i + "\n" + box + "\nlavfi.signalstats.YAVG=0.075").join("\n");
  expect(parseDifference(data).centres).toEqual([[8, 7], undefined, undefined, undefined]);
});

function track(x: (i: number) => number | undefined, fps = 30) {
  const points = Array.from({ length: 3 * fps }, (_, i): [number, number] => [i / fps, 0.06]);
  const centres = points.map((_, i): [number, number] | undefined => {
    const px = x(i);
    return px === undefined ? undefined : [px, 30];
  });
  return analyzeEnergy({ fps, baseline: 0.01, points, centres }, film);
}

it.each([24, 25, 30, 60])("recognizes compact travel at %i fps", (fps) => {
  expect(track(i => 10 + i, fps).deadZones).toEqual([]);
});

it("allows repeated exposures at half the delivery rate", () => {
  expect(track(i => i % 2 === 0 ? 20 + i : undefined, 60).deadZones).toEqual([]);
});

it("does not stitch two short moves across a cut or alter global flash detection", () => {
  const timeline = { scenes: [{ start: 0, tweens: [] }, { start: 0.2, tweens: [] }] };
  const points = Array.from({ length: 60 }, (_, i): [number, number] => [i / 30, i === 17 || i === 18 ? 65 : 0.06]);
  const centres = points.map((_, i): [number, number] | undefined => i <= 12 ? [i, 14] : undefined);
  const curve = { points, centres, baseline: 0, fps: 30 };
  expect(analyzeEnergy(curve, film).localMotion).toHaveLength(1);
  const cut = analyzeEnergy(curve, { timeline } as unknown as BuildResult);
  expect(cut.localMotion).toEqual([]);
  expect(cut.findings.some(f => f.rule === "motion-flash")).toBe(true);
});

it("keeps stillness warnings for a stationary pulse, jitter, alternating flashes and sparse jumps", () => {
  for (const x of [
    () => 10,
    (i: number) => 10 + (i % 3),
    (i: number) => i % 2 === 0 ? 10 : 80,
    (i: number) => i % 10 === 0 ? i : undefined,
    (i: number) => i < 30 ? 10 : 40,
  ]) expect(track(x).deadZones).toHaveLength(1);
});
