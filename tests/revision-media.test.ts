import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyRanges } from "../src/cli/lib/revision-media.js";

const input = { before: "a.mp4", after: "b.mp4", baseBuild: "a", candidateBuild: "b", frames: 48, fps: 24 };
const picture = { kind: "picture", scene: "dial", before: 4, after: 12, count: 6 } as const;
const audio = { ...picture, kind: "audio" } as const;

it("guards both half-open frame intervals before opening a file or browser", async () => {
  await expect(verifyRanges({ ...input, ranges: [] })).rejects.toThrow("interval");
  for (const patch of [{ count: 0 }, { after: 43 }, { before: -1 }, { before: 43 }, { count: 1.5 }, { after: NaN }])
    await expect(verifyRanges({ ...input, ranges: [{ ...picture, ...patch }] })).rejects.toThrow("timeline");
  await expect(verifyRanges({ ...input, fps: 0, ranges: [picture] })).rejects.toThrow("timebase");
});

it("leaves copy and timing to the planner", async () => {
  const ranges = [{ ...picture, kind: "timing" }, { ...picture, kind: "copy" }] as const;
  expect(await verifyRanges({ ...input, ranges: [...ranges] })).toEqual({ ok: true, checks: [] });
});

describe.runIf(process.env.CT_SLOW === "1")("real protected media", () => {
  let dir: string;
  let source: typeof input;

  function movie(name: string, sound: "mute" | "impulse" | "mono" | "absent", flash?: number) {
    const file = join(dir, name + ".mp4");
    // A single transient in the right channel at the very last sample of
    // candidate frame 17. Lossless audio avoids codec pre-echo in this check.
    const signal = sound === "mono" ? "0" : sound === "impulse" ? "0|if(eq(n\\,35999)\\,0.5\\,0)" : "0|0";
    execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "color=black:s=128x72:r=24:d=2",
      ...(sound === "absent" ? [] : ["-f", "lavfi", "-i", "aevalsrc=" + signal + ":s=48000:d=2", "-c:a", "alac"]),
      ...(flash === undefined ? [] : ["-vf", "drawbox=color=white:t=fill:enable='eq(n," + flash + ")'"]),
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", file,
    ]);
    return file;
  }

  function build(name: string, offset: number, changed = -1) {
    const path = join(dir, name);
    mkdirSync(path);
    writeFileSync(join(path, "manifest.json"), JSON.stringify({ width: 128, height: 72 }));
    writeFileSync(join(path, "index.html"), `<!doctype html><body style="margin:0;background:#000">
      <div style="width:2px;height:2px;background:#fff"></div><script>
      window.__ct = {
        ready: Promise.resolve(), timeline: { width:128, height:72, fps:24, duration:2 },
        seek(t) {
          const n = Math.round(t * 24);
          const pixel = document.querySelector("div");
          pixel.style.transform = "translateX(" + (n - ${offset} + 10) + "px)";
          pixel.style.background = n === ${changed} ? "#f00" : "#fff";
        }
      };
    </script>`);
    return path;
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "ct-verify-"));
    const before = movie("reference", "mute");
    source = { ...input, before, after: before, baseBuild: build("base", 0), candidateBuild: build("candidate", 8) };
  });
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

  it("compares the corresponding frames when pictures move and checks the first and last protected samples", async () => {
    const after = movie("changed", "impulse", 12);
    const result = await verifyRanges({ ...source, after, ranges: [
      audio, picture, { ...audio, count: 5 }, { ...picture, before: 5, after: 13, count: 5 },
    ] });
    expect(result.ok).toBe(false);
    expect(result.checks).toMatchObject([
      { kind: "audio", ok: false, firstMismatch: 17 },
      { kind: "picture", ok: false, firstMismatch: 12 },
      { kind: "audio", ok: true },
      { kind: "picture", ok: true },
    ]);
    expect(result.checks[1].detail).toContain("matched exactly");
  });

  it("catches a tiny composed change even if the encodes are byte-identical", async () => {
    const candidateBuild = build("different", 8, 15);
    const result = await verifyRanges({ ...source, candidateBuild, ranges: [picture, { ...picture, count: 3 }] });
    expect(result.checks).toMatchObject([{ ok: false, firstMismatch: 15 }, { ok: true }]);
    expect(result.checks[0].detail).toContain("RMS 0.00");
  });

  it("does not mistake silence for a missing channel or track", async () => {
    for (const mode of ["absent", "mono"] as const) {
      const result = await verifyRanges({ ...source, after: movie(mode, mode), ranges: [audio] });
      expect(result.ok).toBe(false);
      expect(result.checks[0].detail).toMatch(/channel|track/);
    }
  });

  it("fails closed on a timeline mismatch or unreadable file", async () => {
    for (const patch of [{ fps: 25 }, { after: join(dir, "missing.mp4") }]) {
      const result = await verifyRanges({ ...source, ...patch, ranges: [picture, audio] });
      expect(result.ok).toBe(false);
      expect(result.checks).toMatchObject([{ ok: false }, { ok: false }]);
    }
  });

  it("keeps local file paths out of portable verification diagnostics", async () => {
    const result = await verifyRanges({ ...source, baseBuild: join(dir, "private-source"), ranges: [picture] });
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result.checks)).not.toContain("private-source");
    expect(JSON.stringify(result.checks)).not.toContain(dir);
  });
});
