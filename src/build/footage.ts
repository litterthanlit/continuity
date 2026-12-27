import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ffmpeg, run } from "../cli/lib/ffmpeg.js";
import type { Timeline } from "../motion/types.js";
import type { FrameStrip } from "../runtime/footage.js";
import { firstFrame } from "../spec/storyboard.js";
import type { Finding } from "../spec/findings.js";

interface Clip {
  file: string;
  strip: FrameStrip;
  offset: number;
  rate: number;
  decoder: string[];
  element: string;
  scene: string;
}

// Never interpret text playlists, remote protocols or file references in a
// project as an input list. MOV's external data references are disabled by default.
const local = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"];

async function inspect(root: string, src: string, alpha: boolean) {
  const parts = src.split("/");
  let file = root;
  if (parts.shift() !== "assets" || parts.some(p => !/^[\w-][\w. -]*$/.test(p))) throw Error("Invalid footage path");
  for (const part of ["assets", ...parts]) {
    file = join(file, part);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat || stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))
      throw Error("Missing or linked footage: " + src);
  }
  if (!lstatSync(file).isFile()) throw Error("Expected a regular video: " + src);
  const info = await run(process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe", [
    "-v", "error", ...local, "-select_streams", "V:0", "-show_entries",
    "stream=codec_name,pix_fmt,duration:stream_tags=alpha_mode", "-of", "json", file,
  ]);
  if (info.code) throw Error("Cannot read video: " + src);
  const stream = JSON.parse(info.stdout).streams?.[0];
  if (!stream?.codec_name) throw Error("No video track: " + src);
  const vp9Alpha = stream.codec_name === "vp9" && (stream.tags?.alpha_mode ?? stream.tags?.ALPHA_MODE) === "1";
  if (alpha && !vp9Alpha && !/^(?:yuva|rgba|argb|bgra|abgr|gbrap|ya)/.test(stream.pix_fmt))
    throw Error("Expected footage with an alpha channel: " + src);
  return { file, duration: Number(stream.duration), decoder: alpha && vp9Alpha ? ["-c:v", "libvpx-vp9"] : [] };
}

/** Resolve one clock for both the standalone browser and HyperFrames. Frame
 * zero is the first actual delivery frame in the half-open clip interval. */
export async function planFootage(document: Document, root: string, timeline: Timeline, findings: Finding[]) {
  const clips: Clip[] = [];
  const { fps } = timeline;
  for (const img of document.querySelectorAll("img[data-ct-footage]")) {
    const scene = img.closest("[data-ct-scene]")!.getAttribute("data-ct-scene")!;
    const element = img.parentElement!.getAttribute("data-ct")!;
    const win = timeline.scenes.find(s => s.scene === scene)!;
    try {
      const { src, at, offset, duration, rate, alpha } = JSON.parse(img.getAttribute("data-ct-footage")!);
      const { file, duration: available, decoder } = await inspect(root, src, alpha);
      const first = firstFrame(win.start + at, fps);
      const count = firstFrame(win.start + at + duration, fps) - first;
      if (count <= 0) throw Error("Footage window contains no delivery frame.");
      const inPoint = offset + Math.max(0, first / fps - win.start - at) * rate;
      if (inPoint + (count - 1) * rate / fps >= available)
        throw Error("Footage runs past the video track: " + src);
      const strip: FrameStrip = { first, count, folder: "ct-frames/" + clips.length, ext: alpha ? "png" : "jpg" };
      img.removeAttribute("data-ct-footage");
      img.setAttribute("data-ct-strip", JSON.stringify(strip));
      img.setAttribute("src", strip.folder + "/0." + strip.ext);
      clips.push({ file, strip, offset: inPoint, rate, decoder, element, scene });
    } catch (e) {
      findings.push({ source: "build", rule: "footage", severity: "error", scene, element, message: (e as Error).message });
    }
  }
  return clips;
}

/** Decode the requested interval only. No nested video clocks, audio leakage,
 * browser codec assumptions or seeking from the previous preview frame. */
export async function extractFootage(clips: Clip[], dir: string, fps: number, findings: Finding[]) {
  for (const { file, strip, offset, rate, decoder, element, scene } of clips) {
    const dest = join(dir, strip.folder);
    mkdirSync(dest, { recursive: true });
    const output = strip.ext === "png" ? ["-pix_fmt", "rgba", "-compression_level", "2"] : ["-q:v", "2", "-pix_fmt", "yuvj444p"];
    // An integer multiple of output fps keeps frame boundaries exact. AVTB's
    // microseconds make 30 → 60 hold adjacent frames for 2, 3, 1 ticks.
    const filter = "settb=1/" + (fps * 1_000_000) + ",setpts=round((PTS-STARTPTS-" + offset + "/TB)/" + rate + ")" +
      ",fps=" + fps + ":start_time=0:round=up:eof_action=pass";
    const result = await ffmpeg(["-nostdin", "-v", "error", "-xerror", ...local, ...decoder, "-i", file, "-map", "0:V:0", "-an",
      "-vf", filter, "-frames:v", String(strip.count), "-threads", "2", ...output, "-start_number", "0", join(dest, "%d." + strip.ext)]);
    const count = readdirSync(dest).length;
    if (result.code || count !== strip.count) findings.push({
      source: "build", rule: "footage-decode", severity: "error", scene, element,
      message: "Decoded " + count + " of " + strip.count + " frames. Check trim, rate and video integrity. " + result.stderr.slice(-400),
    });
  }
}
