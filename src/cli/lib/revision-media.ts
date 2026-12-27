import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "puppeteer-core";
import sharp from "sharp";
import type { RevisionRange as Range } from "../../spec/revision.js";
import { firstFrame } from "../../spec/storyboard.js";
import { serveDir, withBrowser } from "./browser.js";

type Kind = "picture" | "audio";
type Input = { before: string; after: string; baseBuild: string; candidateBuild: string; fps: number; frames: number; ranges: Range[] };
type Check = { kind: Kind; scene: string; ok: boolean; detail: string; firstMismatch?: number };
type Result = { ok: boolean; checks: Check[] };
type Track = {
  index: number; codec_type: string; start_time: string; duration: string; nb_frames: string;
  width: number; height: number; pix_fmt: string; side_data_list?: { rotation?: number }[];
  sample_aspect_ratio?: string; color_space?: string; color_range?: string; color_transfer?: string; color_primaries?: string;
  sample_rate: string; channels: number; channel_layout: string;
};
type Packet = { stream_index: number; pts_time: string; duration_time: string };

const ffprobe = process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe";
const ffmpeg = process.env.HYPERFRAMES_FFMPEG_PATH || "ffmpeg";
const source = (file: string) => ["-protocol_whitelist", "file,pipe", "-f", "mov", "-i", file];
const decode = (file: string) => ["-threads", "2", ...source(file)];
const tolerance = 2; // per-frame, per-plane RMS in 8-bit levels
const sampleLimit = 1 / 32768; // one PCM16 step, measured in native float PCM
// These messages enter shareable pages. Browser exceptions and filesystem
// errors can contain private paths or source text.
class MeasurementError extends Error {}
const message = (e: unknown) => e instanceof MeasurementError ? e.message : "Could not verify the composition or media.";

function run(binary: string, args: string[]) {
  try {
    return execFileSync(binary, ["-v", "error", ...args], {
      maxBuffer: 32 << 20, timeout: 90_000, stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    throw new MeasurementError("Could not verify the protected media. Check the MP4, FFmpeg and FFprobe.");
  }
}

// Packet timestamps matter: equal average frame rates can hide a skipped frame.
// Sort by presentation time because B-frames arrive in decoding order.
export function inspectDelivery(file: string, { frames, fps }: Pick<Input, "frames" | "fps">, kind: "delivery" | "animatic" = "delivery") {
  const { streams, packets }: { streams: Track[]; packets: Packet[] } = JSON.parse(run(ffprobe, [
    ...source(file), "-of", "json", "-show_entries",
    "stream=index,codec_type,width,height,pix_fmt,nb_frames,duration,sample_rate,channels,channel_layout,start_time," +
      "sample_aspect_ratio,color_space,color_range,color_transfer,color_primaries" +
      ":stream_side_data=rotation:packet=stream_index,pts_time,duration_time",
  ]).toString());
  const video = streams.filter(s => s.codec_type === "video");
  const v = video[0];
  const stamps = packets.filter(p => p.stream_index === v?.index).map(p => Number(p.pts_time)).sort((a, b) => a - b);
  if (video.length !== 1 || !v.width || !v.height || Math.max(v.width, v.height) > 4096 ||
      (v.pix_fmt !== "yuv420p" && !(kind === "animatic" && v.pix_fmt === "yuvj420p")) ||
      v.side_data_list?.some(s => s.rotation) || (v.sample_aspect_ratio && v.sample_aspect_ratio !== "1:1") ||
      Number(v.nb_frames) !== frames || stamps.length !== frames || !(Math.abs(Number(v.duration) - frames / fps) < 0.000002) ||
      stamps.some((t, i) => !Number.isFinite(t) || Math.abs(t - i / fps) > 0.000002))
    throw new MeasurementError("Expected one unrotated YUV420p delivery track on the exact frame clock.");
  const tracks = streams.filter(s => s.codec_type === "audio");
  const color = [v.color_range, v.color_space, v.color_primaries, v.color_transfer].join("/");
  return { width: v.width, height: v.height, color, audio: tracks.length === 1 ? tracks[0] : undefined, packets };
}

function audioShape(info: ReturnType<typeof inspectDelivery>, end: number) {
  const track = info.audio;
  if (!track) throw new MeasurementError("Audio lock requires one audio track in each render.");
  const rate = Number(track.sample_rate);
  const { channels, channel_layout: layout } = track;
  if (!Number.isInteger(rate) || rate <= 0 || rate > 384_000 || !Number.isInteger(channels) || channels < 1 || channels > 8 || !layout ||
      Number(track.start_time) !== 0 || !(Number(track.duration) + 0.5 / rate >= end))
    throw new MeasurementError("Missing audio samples, channel layout or time alignment.");
  const packets = info.packets.filter(p => p.stream_index === track.index);
  let stop: number | undefined;
  for (const p of packets) {
    const t = Number(p.pts_time);
    const length = Number(p.duration_time);
    if (!Number.isFinite(t) || !(length > 0) || (stop === undefined ? t > 0 : Math.abs(t - stop) > 0.000002))
      throw new MeasurementError("Discontinuous audio timestamps.");
    stop = t + length;
  }
  if (stop === undefined || stop + 0.5 / rate < end) throw new MeasurementError("Audio ends before the protected interval.");
  return { rate, channels, layout };
}

function pcm(file: string, start: number, count: number, channels: number) {
  const data = run(ffmpeg, ["-xerror", ...decode(file), "-map", "0:a:0", "-af",
    "atrim=start_sample=" + start + ":end_sample=" + (start + count), "-f", "f32le", "-"]);
  if (data.length !== count * channels * 4) throw new MeasurementError("Incomplete protected audio decode.");
  return data;
}

function sound(input: Input, r: Range, a: ReturnType<typeof inspectDelivery>, b: ReturnType<typeof inspectDelivery>): Check {
  const { fps } = input;
  const { rate, channels, layout } = audioShape(a, (r.before + r.count) / fps);
  const candidate = audioShape(b, (r.after + r.count) / fps);
  if (candidate.rate !== rate || candidate.channels !== channels || candidate.layout !== layout)
    throw new MeasurementError("The audio sample rate or channel layout changed.");
  const sample = (n: number) => Math.ceil(n * rate / fps);
  const count = sample(r.before + r.count) - sample(r.before);
  if (count < 1 || count !== sample(r.after + r.count) - sample(r.after))
    throw new MeasurementError("Unequal sample counts in the protected audio windows.");

  // Bound memory independently of clip length. Never resample or mix down.
  let peak = 0;
  let firstMismatch: number | undefined;
  const chunk = Math.floor((16 << 20) / (channels * 4));
  for (let offset = 0; offset < count; offset += chunk) {
    const size = Math.min(chunk, count - offset);
    const start = sample(r.after) + offset;
    const x = pcm(input.before, sample(r.before) + offset, size, channels);
    const y = pcm(input.after, start, size, channels);
    for (let i = 0; i < x.length; i += 4) {
      const delta = Math.abs(x.readFloatLE(i) - y.readFloatLE(i));
      if (!Number.isFinite(delta)) throw new MeasurementError("Invalid PCM sample.");
      peak = Math.max(peak, delta);
      if (delta > sampleLimit && firstMismatch === undefined)
        firstMismatch = Math.floor((start + Math.floor(i / (4 * channels))) * fps / rate);
    }
  }
  return {
    kind: "audio", scene: r.scene, ok: firstMismatch === undefined, firstMismatch,
    detail: count + " samples per channel at " + rate + " Hz, " + layout + ". Peak difference " +
      peak.toPrecision(4) + " of full scale (limit 1/32768).",
  };
}

function encoded(input: Input, r: Range) {
  const clip = (n: number) => "trim=start_frame=" + n + ":end_frame=" + (n + r.count) + ",setpts=PTS-STARTPTS";
  const graph = "[0:v:0]" + clip(r.before) + "[a];[1:v:0]" + clip(r.after) +
    "[b];[a][b]psnr=stats_file=-:shortest=1:repeatlast=0";
  const lines = run(ffmpeg, ["-xerror", ...decode(input.before), ...decode(input.after),
    "-filter_complex_threads", "2", "-filter_complex", graph, "-an", "-f", "null", "-"]).toString().trim().split("\n");
  if (lines.length !== r.count) throw new MeasurementError("Incomplete protected picture decode.");
  let peak = 0;
  let firstMismatch: number | undefined;
  for (const [i, line] of lines.entries()) {
    const fields = Object.fromEntries(line.trim().split(/\s+/).map(item => item.split(":")));
    const rms = Math.sqrt(Math.max(Number(fields.mse_y), Number(fields.mse_u), Number(fields.mse_v)));
    if (Number(fields.n) !== i + 1 || !Number.isFinite(rms)) throw new MeasurementError("Invalid decoded frame measurement.");
    peak = Math.max(peak, rms);
    if (rms > tolerance && firstMismatch === undefined) firstMismatch = r.after + i;
  }
  return { peak, firstMismatch };
}

// Chrome throttles hidden tabs. Visit each composition in turn in the same
// browser, keeping just one digest per frame of uncompressed RGBA.
async function composed(browser: Browser, input: Input, side: "before" | "after", file: ReturnType<typeof inspectDelivery>, deadline: number) {
  const dir = side === "before" ? input.baseBuild : input.candidateBuild;
  const { width, height } = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const scale = file.width / width;
  if (![1, 2].includes(scale) || scale * height !== file.height) throw new MeasurementError("Build and encode dimensions differ.");
  const page = await browser.newPage();
  const server = await serveDir(dir);
  let failed = false;
  page.on("pageerror", () => { failed = true; });
  page.on("requestfailed", req => {
    if (["image", "font", "stylesheet", "script"].includes(req.resourceType())) failed = true;
  });
  page.on("response", res => {
    if (res.status() >= 400 && !res.url().endsWith("/favicon.ico")) failed = true;
  });
  try {
    await page.setViewport({ width, height, deviceScaleFactor: scale });
    await page.goto(server.url, { waitUntil: "load" });
    await page.waitForFunction(() => !!window.__ct, { timeout: 15_000 });
    const tl = await page.evaluate(async () => {
      const api = window.__ct!;
      await api.ready;
      await document.fonts.ready;
      await Promise.all([...document.images].map(img => img.decode()));
      const { fps, width, height, duration } = api.timeline;
      return { fps, width, height, duration };
    });
    if (failed || tl.width !== width || tl.height !== height || tl.fps !== input.fps || firstFrame(tl.duration, tl.fps) !== input.frames)
      throw new MeasurementError("Missing assets or a different composition timeline.");
    const cdp = await page.createCDPSession();
    const pictures = new Map<number, string>();
    for (const range of input.ranges) if (range.kind === "picture") {
      for (let frame = range[side]; frame < range[side] + range.count; frame++) {
        if (pictures.has(frame)) continue;
        if (Date.now() > deadline) throw new MeasurementError("Timed out verifying all protected frames.");
        await page.evaluate(async t => {
          window.__ct!.seek(t);
          // A transformed layer may reuse a different subset of the preceding frame's
          // raster tiles even for identical frames. Force a fresh layout and
          // allow a full paint before reading exact pixels, with no tolerance.
          const style = document.body.style;
          const display = style.display;
          style.display = "none";
          void document.body.offsetWidth;
          style.display = display;
          void document.body.offsetWidth;
          await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        }, frame / input.fps);
        const { data } = await cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
        const image = await sharp(Buffer.from(data, "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        if (failed || image.info.width !== file.width || image.info.height !== file.height)
          throw new MeasurementError("The composition failed to capture a protected frame.");
        pictures.set(frame, createHash("sha256").update(image.data).digest("hex"));
      }
    }
    return pictures;
  } finally {
    await server.close();
    await page.close();
  }
}

export async function verifyRanges(input: Input): Promise<Result> {
  const { frames, fps } = input;
  if (!Number.isSafeInteger(fps) || fps < 1 || !Number.isSafeInteger(frames) || frames < 1 || !input.ranges.length)
    throw new MeasurementError("Expected a positive delivery timebase and at least one protected interval.");
  if (input.ranges.some(r => !["picture", "audio", "timing", "copy"].includes(r.kind))) throw new MeasurementError("Unknown protected interval.");
  const ranges = input.ranges.filter((r): r is Range & { kind: Kind } => r.kind === "picture" || r.kind === "audio");
  for (const { count, before, after } of ranges) {
    if (![before, after, count].every(Number.isSafeInteger) || count < 1 || before < 0 || after < 0 ||
        before + count > frames || after + count > frames) throw new MeasurementError("Protected interval leaves the delivery timeline.");
  }
  if (!ranges.length) return { ok: true, checks: [] };
  const failed = (e: unknown) => ranges.map(({ kind, scene }) => ({ kind, scene, ok: false, detail: message(e) }));
  let checks: Check[];
  try {
    const a = inspectDelivery(input.before, input);
    const b = inspectDelivery(input.after, input);
    if (a.width !== b.width || a.height !== b.height) throw new MeasurementError("The delivery dimensions changed.");
    checks = failed(new MeasurementError("No measurement."));
    for (const [i, r] of ranges.entries()) if (r.kind === "audio") {
      try { checks[i] = sound(input, r, a, b); }
      catch (e) { checks[i].detail = message(e); }
    }
    if (ranges.some(r => r.kind === "picture")) await withBrowser(async browser => {
      if (a.color !== b.color) throw new MeasurementError("Delivery color metadata changed.");
      const deadline = Date.now() + 10 * 60_000;
      const version = await browser.version();
      const left = await composed(browser, input, "before", a, deadline);
      const right = await composed(browser, input, "after", b, deadline);
      for (const [i, r] of ranges.entries()) if (r.kind === "picture") {
        const movie = encoded(input, r);
        let mismatch: number | undefined;
        for (let n = 0; n < r.count; n++) {
          if (left.get(r.before + n) !== right.get(r.after + n)) {
            mismatch = r.after + n;
            break;
          }
        }
        const first = Math.min(mismatch ?? Infinity, movie.firstMismatch ?? Infinity);
        checks[i] = {
          kind: r.kind, scene: r.scene, ok: first === Infinity, firstMismatch: first === Infinity ? undefined : first,
          detail: r.count + " composed frames in " + version + (mismatch === undefined ? " matched exactly." : " changed at frame " + mismatch + ".") +
            " Worst encoded plane RMS " + movie.peak.toFixed(2) + " / 255 (limit " + tolerance + ").",
        };
      }
    });
  } catch (e) {
    checks = failed(e);
  }
  return { ok: checks.every(c => c.ok), checks };
}
