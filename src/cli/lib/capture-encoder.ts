import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Match the pinned HyperFrames JPEG → BT.709 pipeline on a white strip.
// Some x86 libswscale builds leave the final eight columns black at 1080px.
function whiteEdge(binary: string, flags: string[]) {
  const result = spawnSync(binary, [
    "-v", "error", ...flags, "-f", "lavfi", "-i", "color=white:size=1080x32,format=yuvj420p",
    "-vf", "scale=in_color_matrix=bt601:in_range=pc:flags=neighbor,format=gbrp," +
      "scale=out_color_matrix=bt709:out_range=tv:flags=neighbor,format=yuv420p,crop=16:2:iw-16:0,extractplanes=y",
    "-frames:v", "1", "-f", "rawvideo", "-",
  ], { timeout: 5000 });
  if (result.status !== 0 || result.stdout.length !== 32) return;
  const samples = result.stdout;
  if (samples.every(y => y > 220)) return "clean";
  if (samples.every((y, i) => i % 16 < 8 ? y > 220 : y < 25)) return "stripe";
}

/** Scope the fallback to one render. Never change the caller's FFmpeg or its environment. */
export async function withCaptureEncoder<T>(width: number, render: (env: Record<string, string>) => Promise<T>) {
  const binary = process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg";
  if (width !== 1080 || process.arch !== "x64" || whiteEdge(binary, []) !== "stripe") return render({});
  if (process.platform === "win32" || whiteEdge(binary, ["-cpuflags", "-ssse3"]) !== "clean") {
    throw new Error("FFmpeg paints the last eight columns black at 1080px. Set HYPERFRAMES_FFMPEG_PATH to a different FFmpeg build.");
  }
  const dir = mkdtempSync(join(tmpdir(), "ct-encoder-"));
  try {
    const file = join(dir, "ffmpeg");
    // Keep the configured path out of shell source, including when it contains spaces.
    writeFileSync(file, '#!/bin/sh\nexec "$CT_CAPTURE_FFMPEG" -cpuflags -ssse3 "$@"\n', { mode: 0o700 });
    return await render({ HYPERFRAMES_FFMPEG_PATH: file, CT_CAPTURE_FFMPEG: binary });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
