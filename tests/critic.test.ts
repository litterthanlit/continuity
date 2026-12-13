import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { assess, assessmentSchema, improves, inspectShots, type Creative } from "../src/cli/lib/critic.js";
import { ffmpeg, run } from "../src/cli/lib/ffmpeg.js";
import { videoJudge } from "../src/cli/lib/video-judge.js";

const shots = [{ scene: "intro", start: 0, duration: 1 }, { scene: "finish", start: 1, duration: 1 }];
const silent = { present: false } as const;
const normal = { present: true, lufs: "-16", truePeakDb: "-1.3" } as const;
const quiet = { ...normal, lufs: "-33", truePeakDb: "-17" };
const creative: Creative = {
  model: "gemini-test",
  muted: { product: "sampler", action: "tap", result: "beat" },
  assessment: {
    scores: { intent: 4, composition: 5, typography: 4, temporal: 3, craft: 4 },
    sound: "A kick lands on the first pad.",
    observations: [
      { time: 0.1, evidence: "First pad lights up.", fix: null, seconds: 0 },
      { time: 1.2, evidence: "CTA leaves early.", fix: "Extend the end card.", seconds: 0.4 },
    ],
  },
};

it("measures audio and picture from their own scene windows and preserves silence", () => {
  const pcm = new Float32Array(32000);
  pcm.fill(0.5, 20000, 20800);
  const curve = { fps: 30, baseline: 0, points: [[0.4, 12], [1, 16]] as [number, number][] };
  const result = inspectShots(shots, curve, pcm);
  expect(result[0]).toMatchObject({ motionAt: 0.4, sound: { at: null } });
  expect(result[1]).toMatchObject({ motionAt: 1, sound: { at: 1.25, peakRmsDb: -6 } });
  expect(inspectShots(shots, curve)[1].sound).toBeNull();
});

it("respects headroom and never invents gain for missing or silent audio", () => {
  expect(assess(quiet, [], shots, 0.1).edit).toEqual({ kind: "volume", value: 0.5957 });
  expect(assess(normal, [], shots, 0.8).edit).toBeUndefined();
  expect(assess({ ...quiet, lufs: "-inf" }, [], shots, 0.1).edit).toBeUndefined();
  expect(assess(silent, [], shots, 1).issues[0].severity).toBe("error");
});

it("limits retiming to silent shots and rejects invalid model edits", () => {
  expect(assess(silent, [], shots, undefined, creative).edit).toEqual({ kind: "duration", scene: "finish", seconds: 0.4 });
  expect(assess(normal, [], shots, 1, creative).edit).toBeUndefined();
  const invalid = structuredClone(creative.assessment);
  invalid.observations[0].seconds = 8;
  expect(assessmentSchema.safeParse(invalid).success).toBe(false);
  expect(assessmentSchema.safeParse({ ...creative.assessment, command: "edit" }).success).toBe(false);
});

it("keeps the original on ties, lost sound, new issues, missing judge or a lower axis", () => {
  const first = assess(quiet, [], shots, 0.1, creative);
  const next = assess(normal, [], shots, 0.6, creative);
  expect(improves(first, next)).toBe(true);
  expect(improves(first, first)).toBe(false);
  expect(improves(first, { ...next, audio: silent })).toBe(false);
  expect(improves(first, { ...next, creative: undefined })).toBe(false);
  expect(improves(first, { ...next, issues: [{ ...first.issues[0], rule: "frame-flash" }] })).toBe(false);
  const missing = structuredClone(next);
  missing.creative!.muted.result = "unclear";
  expect(improves(first, missing)).toBe(false);
  const worse = structuredClone(next);
  worse.creative!.assessment.scores.typography--;
  expect(improves(first, worse)).toBe(false);
});

it.runIf(process.env.CT_SLOW === "1")("makes a blind silent proxy then an audiovisual proxy and validates responses without uploading", async () => {
  const dir = mkdtempSync(join(tmpdir(), "critic-test-"));
  const file = join(dir, "test.mp4");
  const calls: string[] = [];
  vi.stubEnv("GEMINI_API_KEY", "fake-key");
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const [media, prompt] = JSON.parse(String(init.body)).contents[0].parts;
    const path = join(dir, calls.length + ".mp4");
    writeFileSync(path, Buffer.from(media.inlineData.data, "base64"));
    const streams = await run("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width", "-of", "csv", path]);
    const muted = calls.length % 2 === 0;
    expect(streams.stdout.includes("audio")).toBe(!muted);
    expect(streams.stdout).toContain(muted ? "390" : "960");
    expect(prompt.text.includes("PRIVATE BRIEF")).toBe(!muted);
    calls.push(prompt.text);
    const answer = muted ? creative.muted : creative.assessment;
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] });
  });
  try {
    expect((await ffmpeg(["-v", "error", "-f", "lavfi", "-i", "color=s=320x180:d=2",
      "-f", "lavfi", "-i", "sine=duration=2", "-c:v", "libx264", "-c:a", "aac", file])).code).toBe(0);
    expect(await videoJudge(file, creative.model, "PRIVATE BRIEF", 2, true)).toEqual(creative);
    await expect(videoJudge(file, creative.model, "PRIVATE BRIEF", 1, true)).rejects.toThrow("timestamps");
    expect(calls).toHaveLength(4);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
