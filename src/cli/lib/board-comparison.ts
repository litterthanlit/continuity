import { readFileSync } from "node:fs";
import { join } from "node:path";
import { depDir, resolveDep } from "../../paths.js";
import { ASPECTS } from "../../spec/storyboard.js";
import type { AnimaticPlan } from "./animatic-plan.js";
import { ffmpeg, probe, run, type ProbeInfo } from "./ffmpeg.js";

type Plan = Pick<AnimaticPlan, "fps" | "frames" | "aspect">;
type Chapter = { id: string; from: number; to: number; image: string };

export function checkTimeline(plan: Plan, info: ProbeInfo, layers = 1) {
  const shape = ASPECTS[plan.aspect];
  if (
    !shape ||
    !info.width ||
    !info.height ||
    info.width * shape.height * layers !== info.height * shape.width ||
    info.frames !== plan.frames ||
    info.fps !== plan.fps ||
    !Number.isFinite(info.duration) ||
    Math.abs(info.duration * plan.fps - plan.frames) > 1
  )
    throw Error(
      "The film and drawings must have the same aspect, frame count, duration and frame rate. " +
      `Expected ${plan.aspect} × ${layers} layer(s), ${plan.frames} frames at ${plan.fps} fps. ` +
      `Found ${info.width}×${info.height}, ${info.frames} frames at ${info.fps} fps over ${info.duration}s.`,
    );
}

// The player needs only the public pictures and a chapter index. Never serialize
// a manifest, notes, critique, review paths or operator history into the export.
export function playerHtml(
  video: string,
  data: Plan & {
    slug: string;
    width: number;
    height: number;
    chapters: Chapter[];
    audio: boolean;
    draft: boolean;
  },
  format: "mp4" | "webm" = "mp4",
) {
  const template = readFileSync(new URL("./board-comparison.html", import.meta.url), "utf8");
  const values: Record<string, string> = {
    FONT: readFileSync(resolveDep("@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"), "base64"),
    LICENSE: readFileSync(join(depDir("@fontsource-variable/geist"), "LICENSE"), "utf8")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;"),
    DATA: JSON.stringify(data).replaceAll("<", "\\u003c"),
    VIDEO: video,
    FORMAT: format,
  };
  return template.replace(/@@(FONT|LICENSE|DATA|VIDEO|FORMAT)@@/g, (_, key) => values[key]);
}

// WebM carries duration in a track tag and usually omits nb_frames. Count packets
// in our own CFR output. Audio padding must not hide a missing final video frame.
async function checkPair(file: string, plan: Plan) {
  const tracks = await run(process.env.HYPERFRAMES_FFPROBE_PATH || "ffprobe", [
    "-v", "error", "-count_packets", "-show_entries", "stream=codec_type,duration,nb_read_packets:stream_tags=duration", "-of", "json", file,
  ]);
  if (tracks.code) throw Error("Could not verify the comparison tracks.");
  type Track = { codec_type: string; duration?: string; nb_read_packets: string; tags?: { DURATION?: string } };
  const streams: Track[] = JSON.parse(tracks.stdout).streams;
  const v = streams.find(s => s.codec_type === "video");
  const stamp = v?.duration ?? v?.tags?.DURATION;
  const duration = stamp?.split(":").reduce((seconds, value) => seconds * 60 + Number(value), 0) ?? NaN;
  if (!Number.isFinite(duration) || Math.abs(duration - plan.frames / plan.fps) > 0.0015)
    throw Error("The comparison video track does not cover every frame.");
  checkTimeline(plan, { ...await probe(file), frames: Number(v?.nb_read_packets), duration }, 2);
  return streams.some(s => s.codec_type === "audio");
}

/** One decoder keeps both views locked even during a seek. The film occupies
 * the top half and the drawings occupy the bottom. Never stretch a shorter cut. */
export async function comparisonPage(
  dir: string,
  slug: string,
  movie: AnimaticPlan & { video: string },
  file: string,
  draft: boolean,
  format: "mp4" | "webm",
) {
  const { fps, frames, shots, aspect } = movie;
  const [film, drawing] = await Promise.all([probe(file), probe(movie.video)]);
  for (const info of [film, drawing]) checkTimeline(movie, info);
  const { width, height } = drawing;
  const paired = join(dir, "paired." + format);
  const codec = format === "mp4"
    ? ["-c:a", "copy", "-c:v", "libx264", "-crf", "20", "-maxrate", "1380k", "-bufsize", "2700k", "-preset", "fast", "-movflags", "+faststart"]
    : ["-c:a", "libopus", "-b:a", "128k", "-c:v", "libvpx-vp9", "-crf", "29", "-b:v", "0", "-row-mt", "1", "-cpu-used", "4", "-avoid_negative_ts", "disabled"];
  const centres = shots.map(({ from, to }) => Math.floor((from + to) / 2));
  const picks = [...new Set(centres)].sort((a, b) => a - b);
  const select = picks.map((n) => "eq(n," + n + ")").join("+");
  const fit =
    "scale=" +
    width +
    ":" +
    height +
    ":flags=lanczos:out_color_matrix=bt709,format=yuv420p,setsar=1,settb=1/" +
    fps +
    ",setpts=N";
  const graph = [
    "[0:v:0]" + fit + ",split[film][samples]",
    "[1:v:0]" + fit + "[drawn]",
    "[film][drawn]vstack=shortest=1[pair]",
    "[samples]select='" + select + "',scale=256:-2[thumbs]",
  ].join(";");
  const r = await ffmpeg([
    "-v", "error", "-nostdin", "-xerror", "-threads", "2", "-i", file, "-threads", "1", "-i", movie.video,
    "-filter_complex_threads", "2", "-filter_complex", graph, "-map", "[pair]", "-map", "0:a:0?",
    "-map_metadata", "-1", "-map_metadata:s", "-1", "-map_chapters", "-1", ...codec,
    // vstack can end the container at the start of the final frame on a silent clip.
    "-r", String(fps), "-fps_mode", "cfr", "-threads", "2", "-g", String(fps), "-pix_fmt", "yuv420p",
    "-colorspace", "bt709", "-color_trc", "bt709", "-color_primaries", "bt709", paired,
    "-map", "[thumbs]", "-fps_mode", "vfr", "-threads", "1", "-q:v", "3", join(dir, "%d.jpg"),
  ]);
  if (r.code) throw Error("Could not encode the comparison. " + r.stderr.slice(-600));
  const audio = await checkPair(paired, movie);
  const chapters = shots
    .map(({ id, from, to }, i) => ({
      id,
      from,
      to,
      image: readFileSync(join(dir, picks.indexOf(centres[i]) + 1 + ".jpg"), "base64"),
    }))
    .sort((a, b) => a.from - b.from);
  return playerHtml(readFileSync(paired, "base64"), {
    slug,
    frames,
    fps,
    aspect,
    width,
    height,
    chapters,
    draft,
    audio,
  }, format);
}
